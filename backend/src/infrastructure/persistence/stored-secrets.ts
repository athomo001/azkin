// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { FieldCipher } from "../security/field-cipher";
import { SENSITIVE_NOTIFICATION_CONFIG_KEYS } from "../../application/services/notification-secrets";
import { SENSITIVE_MONITOR_FIELDS } from "../../application/services/monitor-secrets";

/** Qué se cifra en reposo y cómo. Sin cifrador, todo pasa tal cual (tests). */

type Transform = (value: string) => string;

function mapKeys<T extends Record<string, unknown>>(obj: T, keys: readonly string[], fn: Transform): T {
  const out: Record<string, unknown> = { ...obj };
  for (const key of keys) {
    if (typeof out[key] === "string") out[key] = fn(out[key] as string);
  }
  return out as T;
}

function mapHeaderValues(headers: Record<string, string>, fn: Transform): Record<string, string> {
  return Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, typeof v === "string" ? fn(v) : v]));
}

export class StoredSecrets {
  constructor(private readonly cipher: FieldCipher | null) {}

  private enc: Transform = (v) => (this.cipher ? this.cipher.encrypt(v) : v);
  private dec: Transform = (v) => (this.cipher ? this.cipher.decrypt(v) : v);

  sealNotificationConfig(config: Record<string, unknown>): Record<string, unknown> {
    return mapKeys(config, SENSITIVE_NOTIFICATION_CONFIG_KEYS, this.enc);
  }

  openNotificationConfig(config: Record<string, unknown>): Record<string, unknown> {
    return mapKeys(config, SENSITIVE_NOTIFICATION_CONFIG_KEYS, this.dec);
  }

  /** Cifra los campos SNMP presentes en `data` (alta o edición parcial). */
  sealMonitorFields<T extends Record<string, unknown>>(data: T): T {
    return mapKeys(data, SENSITIVE_MONITOR_FIELDS, this.enc);
  }

  openMonitorFields<T extends Record<string, unknown>>(data: T): T {
    return mapKeys(data, SENSITIVE_MONITOR_FIELDS, this.dec);
  }

  /** Los valores de cabeceras suelen ser credenciales (Authorization, API keys): se cifran todos. */
  sealHeaders(headers: Record<string, string>): Record<string, string> {
    return mapHeaderValues(headers, this.enc);
  }

  openHeaders(headers: Record<string, string>): Record<string, string> {
    return mapHeaderValues(headers, this.dec);
  }

  /** Un secreto suelto (API key de NVD, token de OpenCTI). */
  sealValue(value: string | null): string | null {
    return value ? this.enc(value) : null;
  }

  openValue(value: string | null): string | null {
    return value ? this.dec(value) : null;
  }

  /** Respaldos guardados: el payload completo se guarda como un único texto cifrado. */
  sealPayload(payload: unknown): unknown {
    return this.cipher ? this.cipher.encrypt(JSON.stringify(payload)) : payload;
  }

  openPayload<T>(stored: unknown): T {
    if (typeof stored === "string" && FieldCipher.isEncrypted(stored)) {
      const plain = this.dec(stored);
      return (plain ? JSON.parse(plain) : null) as T;
    }
    return stored as T;
  }
}

export const PLAINTEXT_SECRETS = new StoredSecrets(null);
