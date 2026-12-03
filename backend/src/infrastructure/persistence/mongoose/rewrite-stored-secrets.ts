// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { FieldCipher } from "../../security/field-cipher";
import { SENSITIVE_NOTIFICATION_CONFIG_KEYS } from "../../../application/services/notification-secrets";
import { SENSITIVE_MONITOR_FIELDS } from "../../../application/services/monitor-secrets";
import { NotificationModel } from "./schemas/notification.schema";
import { MonitorModel } from "./schemas/monitor.schema";
import { BackupModel } from "./schemas/backup.schema";

/** Devuelve el valor nuevo, el mismo si no hay que tocarlo, o null si no se pudo procesar. */
export type SecretRewrite = (value: string) => string | null;

export interface RewriteResult {
  changed: number;
  failed: number;
}

/**
 * Recorre todos los secretos guardados (canales, monitores, respaldos) y aplica `rewrite` a cada
 * uno. Se usa para sellar al arrancar los valores que siguen en claro y para rotar la clave.
 * Trabaja sobre la colección cruda para no pasar por los defaults ni el casting de Mongoose.
 */
export async function rewriteStoredSecrets(rewrite: SecretRewrite, dryRun = false): Promise<RewriteResult> {
  const result: RewriteResult = { changed: 0, failed: 0 };

  const apply = (value: unknown, set: Record<string, unknown>, path: string): void => {
    if (typeof value !== "string" || value === "") return;
    const next = rewrite(value);
    if (next === null) result.failed++;
    else if (next !== value) {
      set[path] = next;
      result.changed++;
    }
  };

  const flush = async (collection: typeof NotificationModel.collection, id: unknown, set: Record<string, unknown>) => {
    if (!dryRun && Object.keys(set).length > 0) await collection.updateOne({ _id: id as never }, { $set: set });
  };

  for await (const doc of NotificationModel.collection.find({}, { projection: { config: 1 } })) {
    const set: Record<string, unknown> = {};
    const config = (doc.config ?? {}) as Record<string, unknown>;
    for (const key of SENSITIVE_NOTIFICATION_CONFIG_KEYS) apply(config[key], set, `config.${key}`);
    await flush(NotificationModel.collection, doc._id, set);
  }

  const monitorProjection = Object.fromEntries([...SENSITIVE_MONITOR_FIELDS, "headers"].map((f) => [f, 1]));
  for await (const doc of MonitorModel.collection.find({}, { projection: monitorProjection })) {
    const set: Record<string, unknown> = {};
    for (const field of SENSITIVE_MONITOR_FIELDS) apply(doc[field], set, field);
    const headers = (doc.headers ?? {}) as Record<string, unknown>;
    for (const [name, value] of Object.entries(headers)) {
      // Los nombres de cabecera no llevan puntos ni `$`; si alguno los trae, se deja como está.
      if (!/[.$]/.test(name)) apply(value, set, `headers.${name}`);
    }
    await flush(MonitorModel.collection, doc._id, set);
  }

  for await (const doc of BackupModel.collection.find({}, { projection: { payload: 1 } })) {
    const set: Record<string, unknown> = {};
    const payload = typeof doc.payload === "string" ? doc.payload : JSON.stringify(doc.payload);
    apply(payload, set, "payload");
    await flush(BackupModel.collection, doc._id, set);
  }

  return result;
}

/** Cifra con `cipher` lo que todavía esté en claro. Idempotente. */
export function sealPlaintext(cipher: FieldCipher): SecretRewrite {
  return (value) => (FieldCipher.isEncrypted(value) ? value : cipher.encrypt(value));
}

/** Pasa cada secreto de `oldKeyHex` a `newKeyHex`; los que ya estén con la nueva se dejan igual. */
export function reencryptWith(oldKeyHex: string, newKeyHex: string): SecretRewrite {
  return (value) => {
    if (FieldCipher.isEncrypted(value) && !FieldCipher.canDecrypt(value, oldKeyHex) && FieldCipher.canDecrypt(value, newKeyHex)) {
      return value;
    }
    return FieldCipher.reencrypt(value, oldKeyHex, newKeyHex);
  };
}
