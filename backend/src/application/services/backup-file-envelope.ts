// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import crypto from "crypto";
import { promisify } from "util";
import { ValidationError } from "../../domain/errors/domain-error";

const scrypt = promisify(crypto.scrypt) as (
  password: crypto.BinaryLike,
  salt: crypto.BinaryLike,
  keylen: number,
  options: crypto.ScryptOptions,
) => Promise<Buffer>;

export const ENCRYPTED_BACKUP_FORMAT = "azkin-backup-encrypted";
export const BACKUP_PASSPHRASE_MIN_LENGTH = 12;
const BACKUP_PASSPHRASE_MAX_LENGTH = 1024;

/** Coste de scrypt: ~100 ms por intento en un servidor común, lo que encarece adivinar la contraseña. */
const KDF = { N: 2 ** 15, r: 8, p: 1 } as const;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;

export interface EncryptedBackupFile {
  format: typeof ENCRYPTED_BACKUP_FORMAT;
  version: 1;
  kdf: { name: "scrypt"; salt: string; N: number; r: number; p: number };
  cipher: "aes-256-gcm";
  iv: string;
  tag: string;
  data: string;
}

export function isEncryptedBackupFile(value: unknown): value is EncryptedBackupFile {
  return typeof value === "object" && value !== null && (value as { format?: unknown }).format === ENCRYPTED_BACKUP_FORMAT;
}

export function assertBackupPassphrase(passphrase: unknown): asserts passphrase is string {
  if (typeof passphrase !== "string" || passphrase.length < BACKUP_PASSPHRASE_MIN_LENGTH) {
    throw new ValidationError(`La contraseña del respaldo debe tener al menos ${BACKUP_PASSPHRASE_MIN_LENGTH} caracteres`);
  }
  if (passphrase.length > BACKUP_PASSPHRASE_MAX_LENGTH) {
    throw new ValidationError("La contraseña del respaldo es demasiado larga");
  }
}

/**
 * Cifra un respaldo para descargarlo (QA-044): AES-256-GCM con una clave derivada por scrypt de
 * una contraseña que elige el Admin. El archivo no se puede abrir sin ella, ni siquiera con acceso
 * al servidor: así un respaldo perdido o compartido por error no expone cuentas ni credenciales.
 */
export async function encryptBackupFile(payload: unknown, passphrase: string): Promise<EncryptedBackupFile> {
  assertBackupPassphrase(passphrase);
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = await scrypt(passphrase, salt, 32, { ...KDF, maxmem: SCRYPT_MAXMEM });
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
  return {
    format: ENCRYPTED_BACKUP_FORMAT,
    version: 1,
    kdf: { name: "scrypt", salt: salt.toString("base64"), ...KDF },
    cipher: "aes-256-gcm",
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: data.toString("base64"),
  };
}

export async function decryptBackupFile(file: EncryptedBackupFile, passphrase: unknown): Promise<unknown> {
  if (typeof passphrase !== "string" || passphrase.length === 0) {
    throw new ValidationError("Este respaldo está cifrado: escribe su contraseña para importarlo");
  }
  const { kdf } = file;
  // Los parámetros vienen del archivo: se aceptan solo los que este código genera, para que un
  // archivo manipulado no pida un scrypt con memoria o tiempo desmedidos.
  if (file.version !== 1 || kdf?.name !== "scrypt" || kdf.N !== KDF.N || kdf.r !== KDF.r || kdf.p !== KDF.p) {
    throw new ValidationError("Formato de respaldo cifrado no soportado");
  }
  try {
    const key = await scrypt(passphrase, Buffer.from(kdf.salt, "base64"), 32, { ...KDF, maxmem: SCRYPT_MAXMEM });
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(file.iv, "base64"));
    decipher.setAuthTag(Buffer.from(file.tag, "base64"));
    const plain = Buffer.concat([decipher.update(Buffer.from(file.data, "base64")), decipher.final()]);
    return JSON.parse(plain.toString("utf8"));
  } catch {
    throw new ValidationError("Contraseña incorrecta o archivo de respaldo dañado");
  }
}
