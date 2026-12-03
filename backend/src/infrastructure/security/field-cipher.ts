// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { decryptPrivateKey, encryptPrivateKey } from "./tls-key-cipher";
import { logger } from "../logger";

const PREFIX = "enc:v1:";

/**
 * Cifrado de campos sueltos en reposo (AES-256-GCM, misma clave que los secretos de federación).
 * Los valores cifrados llevan el prefijo `enc:v1:`; un valor sin prefijo se considera texto plano
 * de antes del cifrado y se devuelve tal cual, para poder leer datos viejos hasta que se sellen.
 */
export class FieldCipher {
  private warned = false;

  constructor(private readonly keyHex: string) {}

  static isEncrypted(value: unknown): value is string {
    return typeof value === "string" && value.startsWith(PREFIX);
  }

  encrypt(value: string): string;
  encrypt(value: string | null | undefined): string | null | undefined;
  encrypt(value: string | null | undefined): string | null | undefined {
    if (value === null || value === undefined || value === "" || FieldCipher.isEncrypted(value)) return value;
    return PREFIX + encryptPrivateKey(value, this.keyHex);
  }

  /** Si el valor no se puede descifrar (clave cambiada sin re-cifrar) devuelve "" y lo avisa en el log. */
  decrypt(value: string): string;
  decrypt(value: string | null | undefined): string | null | undefined;
  decrypt(value: string | null | undefined): string | null | undefined {
    if (!FieldCipher.isEncrypted(value)) return value;
    try {
      return decryptPrivateKey(value.slice(PREFIX.length), this.keyHex);
    } catch {
      if (!this.warned) {
        this.warned = true;
        logger.error(
          "[cifrado] Hay secretos guardados que no se pueden descifrar con AZKIN_TLS_ENCRYPTION_KEY. " +
            "Si cambiaste la clave (o AZKIN_JWT_SECRET), re-cífralos con: node dist/scripts/reencrypt-federation.js --help",
        );
      }
      return "";
    }
  }

  /** Re-cifra un valor de una clave a otra; null si no se pudo descifrar con la clave anterior. */
  static reencrypt(value: string, oldKeyHex: string, newKeyHex: string): string | null {
    if (!FieldCipher.isEncrypted(value)) return PREFIX + encryptPrivateKey(value, newKeyHex);
    try {
      const plain = decryptPrivateKey(value.slice(PREFIX.length), oldKeyHex);
      return PREFIX + encryptPrivateKey(plain, newKeyHex);
    } catch {
      return null;
    }
  }

  static canDecrypt(value: string, keyHex: string): boolean {
    if (!FieldCipher.isEncrypted(value)) return true;
    try {
      decryptPrivateKey(value.slice(PREFIX.length), keyHex);
      return true;
    } catch {
      return false;
    }
  }
}
