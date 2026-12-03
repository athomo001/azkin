// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
/**
 * Espejo en el cliente de backend/src/application/services/password-policy.ts: mínimo 8
 * caracteres con letra y número (12 para administradores) y máximo 72 bytes. El backend sigue
 * siendo quien decide; esto solo evita que el usuario se entere de la regla por el error del servidor.
 */
export type PasswordRole = 'admin' | 'viewer';

export const PASSWORD_MIN_LENGTH: Record<PasswordRole, number> = { viewer: 8, admin: 12 };
const PASSWORD_MAX_BYTES = 72;
const HAS_LETTER = /\p{L}/u;
const HAS_DIGIT = /[0-9]/;

/** Mensaje de error si la contraseña no cumple la política del rol; null si la cumple. */
export function passwordPolicyError(password: string | null | undefined, role: PasswordRole = 'viewer'): string | null {
  const value = password ?? '';
  if (new TextEncoder().encode(value).length > PASSWORD_MAX_BYTES) {
    return `La contraseña no puede superar los ${PASSWORD_MAX_BYTES} bytes.`;
  }
  if (value.length < PASSWORD_MIN_LENGTH[role] || !HAS_LETTER.test(value) || !HAS_DIGIT.test(value)) {
    return `La contraseña debe tener al menos ${PASSWORD_MIN_LENGTH[role]} caracteres, con al menos una letra y un número.`;
  }
  return null;
}

export function isPasswordStrong(password: string | null | undefined, role: PasswordRole = 'viewer'): boolean {
  return passwordPolicyError(password, role) === null;
}
