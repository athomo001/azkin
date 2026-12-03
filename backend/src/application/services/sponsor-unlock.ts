// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import crypto from "crypto";
import { sha256Hex } from "./hashing";

export const SPONSOR_PROJECT_ID = "azkin";
export const SPONSOR_TOKEN_PREFIX = "AZK1";
export const INSTANCE_ID_LENGTH = 64;
export const INSTANCE_ID_REGEX = /^[0-9A-Za-z]{64}$/;
const BASE62_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
// Mayor múltiplo de 62 menor a 256 (62 * 4 = 248) para sampling sin sesgo de módulo.
const REJECTION_LIMIT = Math.floor(256 / BASE62_ALPHABET.length) * BASE62_ALPHABET.length;
const ED25519_SIGNATURE_BYTES = 64;

/**
 * Clave pública Ed25519 del autor (`athomo001`). Permite únicamente verificar firmas emitidas
 * por la herramienta privada externa; la clave privada jamás se incluye en este repositorio.
 */
export const ATHOMO001_SPONSOR_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA+VPIqxu6viS7CNexXWsugDLbD0Yk6FBELpgJ1kLbXgA=
-----END PUBLIC KEY-----`;

export interface SponsorTokenVerificationResult {
  valid: boolean;
  version: string;
  fingerprint: string;
}

/**
 * Genera un identificador único de 64 caracteres alfanuméricos ([0-9A-Za-z]{64}) usando
 * CSPRNG y rejection sampling sin sesgo.
 */
export function generateBase62InstanceId(length = INSTANCE_ID_LENGTH): string {
  const chars: string[] = [];
  while (chars.length < length) {
    const chunk = crypto.randomBytes(Math.max(32, (length - chars.length) * 2));
    for (const byte of chunk) {
      if (byte >= REJECTION_LIMIT) continue;
      chars.push(BASE62_ALPHABET[byte % BASE62_ALPHABET.length]);
      if (chars.length === length) break;
    }
  }
  return chars.join("");
}

/**
 * Verifica un token `AZK1.<firma_base64url>` contra el payload `<projectId>:<instanceId>`
 * usando Ed25519 y codificación base64url canónica.
 */
export function verifySponsorUnlockToken(
  instanceId: string,
  rawToken: string,
  publicKeyPem = ATHOMO001_SPONSOR_PUBLIC_KEY_PEM,
): SponsorTokenVerificationResult {
  const trimmed = rawToken.trim();
  const invalid: SponsorTokenVerificationResult = { valid: false, version: "", fingerprint: "" };

  if (!INSTANCE_ID_REGEX.test(instanceId) || !trimmed) {
    return invalid;
  }

  const parts = trimmed.split(".");
  if (parts.length !== 2) {
    return invalid;
  }

  const [prefix, sigB64] = parts;
  if (prefix !== SPONSOR_TOKEN_PREFIX || !sigB64 || !/^[A-Za-z0-9_-]+$/.test(sigB64)) {
    return invalid;
  }

  let signature: Buffer;
  try {
    signature = Buffer.from(sigB64, "base64url");
  } catch {
    return invalid;
  }

  if (signature.length !== ED25519_SIGNATURE_BYTES || signature.toString("base64url") !== sigB64) {
    return invalid;
  }

  try {
    const publicKey = crypto.createPublicKey(publicKeyPem);
    const payload = Buffer.from(`${SPONSOR_PROJECT_ID}:${instanceId}`, "utf8");
    const ok = crypto.verify(null, payload, publicKey, signature);
    if (!ok) {
      return invalid;
    }
    const fingerprint = sha256Hex(trimmed).slice(0, 16);
    return { valid: true, version: prefix, fingerprint };
  } catch {
    return invalid;
  }
}
