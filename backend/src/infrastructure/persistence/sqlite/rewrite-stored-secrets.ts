// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { SENSITIVE_MONITOR_FIELDS } from "../../../application/services/monitor-secrets";
import { SENSITIVE_NOTIFICATION_CONFIG_KEYS } from "../../../application/services/notification-secrets";
import { FieldCipher } from "../../security/field-cipher";
import { SqliteDb } from "./sqlite-db";

/** Devuelve el valor nuevo, el mismo si no hay que tocarlo, o null si no se pudo procesar. */
export type SecretRewrite = (value: string) => string | null;

export interface RewriteResult {
  changed: number;
  failed: number;
}

/** Columna de `monitors` para cada campo SNMP sensible. */
const MONITOR_SECRET_COLUMNS: Record<(typeof SENSITIVE_MONITOR_FIELDS)[number], string> = {
  snmpCommunity: "snmp_community",
  snmpV3AuthKey: "snmp_v3_auth_key",
  snmpV3PrivKey: "snmp_v3_priv_key",
};

/**
 * Recorre todos los secretos guardados (canales, monitores, alertas de CVE, respaldos) y aplica `rewrite` a cada
 * uno. Se usa para sellar al arrancar los valores que siguen en claro y para rotar la clave.
 * Trabaja sobre las filas crudas, sin pasar por los repositorios (que abren y sellan solos).
 * Todo en una transacción: o se reescribe todo, o nada.
 */
export function rewriteStoredSecrets(db: SqliteDb, rewrite: SecretRewrite, dryRun = false): RewriteResult {
  const result: RewriteResult = { changed: 0, failed: 0 };

  /** Aplica `rewrite` a un valor; devuelve el nuevo si cambió, o undefined. */
  const apply = (value: unknown): string | undefined => {
    if (typeof value !== "string" || value === "") return undefined;
    const next = rewrite(value);
    if (next === null) {
      result.failed++;
      return undefined;
    }
    if (next === value) return undefined;
    result.changed++;
    return next;
  };

  const run = (): void => {
    for (const row of db.all<{ id: string; config: string }>("SELECT id, config FROM notifications")) {
      const config = JSON.parse(row.config) as Record<string, unknown>;
      let dirty = false;
      for (const key of SENSITIVE_NOTIFICATION_CONFIG_KEYS) {
        const next = apply(config[key]);
        if (next !== undefined) {
          config[key] = next;
          dirty = true;
        }
      }
      if (dirty && !dryRun) db.run("UPDATE notifications SET config = ? WHERE id = ?", [JSON.stringify(config), row.id]);
    }

    const secretColumns = Object.values(MONITOR_SECRET_COLUMNS);
    for (const row of db.all<Record<string, string | null> & { id: string; headers: string }>(
      `SELECT id, headers, ${secretColumns.join(", ")} FROM monitors`,
    )) {
      const sets: Record<string, string> = {};
      for (const column of secretColumns) {
        const next = apply(row[column]);
        if (next !== undefined) sets[column] = next;
      }
      const headers = JSON.parse(row.headers) as Record<string, unknown>;
      let headersDirty = false;
      for (const [name, value] of Object.entries(headers)) {
        const next = apply(value);
        if (next !== undefined) {
          headers[name] = next;
          headersDirty = true;
        }
      }
      if (headersDirty) sets.headers = JSON.stringify(headers);
      const columns = Object.keys(sets);
      if (columns.length > 0 && !dryRun) {
        db.run(`UPDATE monitors SET ${columns.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`, [...Object.values(sets), row.id]);
      }
    }

    // Secretos de las alertas de CVE (spec 11): API key de NVD y token de OpenCTI.
    for (const row of db.all<{ id: string; nvd_api_key_encrypted: string | null; opencti_token_encrypted: string | null }>(
      "SELECT id, nvd_api_key_encrypted, opencti_token_encrypted FROM vulnerability_settings",
    )) {
      const sets: Record<string, string> = {};
      for (const column of ["nvd_api_key_encrypted", "opencti_token_encrypted"] as const) {
        const next = apply(row[column]);
        if (next !== undefined) sets[column] = next;
      }
      const columns = Object.keys(sets);
      if (columns.length > 0 && !dryRun) {
        db.run(`UPDATE vulnerability_settings SET ${columns.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`, [...Object.values(sets), row.id]);
      }
    }

    // El payload se guarda como JSON del respaldo en claro, o como texto JSON con el sellado.
    for (const row of db.all<{ id: string; payload: string }>("SELECT id, payload FROM backups")) {
      const stored = JSON.parse(row.payload) as unknown;
      const next = apply(typeof stored === "string" ? stored : JSON.stringify(stored));
      if (next !== undefined && !dryRun) db.run("UPDATE backups SET payload = ? WHERE id = ?", [JSON.stringify(next), row.id]);
    }
  };

  db.transaction(run);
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
