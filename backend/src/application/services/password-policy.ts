// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { ValidationError } from "../../domain/errors/domain-error";

/**
 * Política de contraseña única para todo el sistema (registro, recuperación, cambio propio y
 * ajeno). Solo valida valores nuevos; las contraseñas ya guardadas siguen sirviendo.
 *
 * - Mínimo 8 caracteres con letra y número; 12 para administradores (QA-050), que controlan todo.
 * - Máximo 72 bytes en UTF-8: bcrypt ignora lo que sigue, así que dos contraseñas largas con el
 *   mismo comienzo serían equivalentes sin que nadie lo sepa. Mejor rechazarlas y decirlo.
 */
export type PasswordRole = "admin" | "viewer";

export const PASSWORD_MIN_LENGTH: Record<PasswordRole, number> = { viewer: 8, admin: 12 };
export const PASSWORD_MAX_BYTES = 72;

const HAS_LETTER = /\p{L}/u;
const HAS_DIGIT = /[0-9]/;

export function passwordPolicyMessage(role: PasswordRole = "viewer"): string {
  return `La contraseña debe tener al menos ${PASSWORD_MIN_LENGTH[role]} caracteres, incluyendo al menos una letra y un número`;
}

/** Mensaje de error si `password` no cumple la política del rol; null si la cumple. */
export function passwordPolicyError(password: unknown, role: PasswordRole = "viewer"): string | null {
  if (typeof password !== "string") return passwordPolicyMessage(role);
  if (Buffer.byteLength(password, "utf8") > PASSWORD_MAX_BYTES) {
    return `La contraseña no puede superar los ${PASSWORD_MAX_BYTES} bytes (unos ${PASSWORD_MAX_BYTES} caracteres sin tildes ni emojis)`;
  }
  if (password.length < PASSWORD_MIN_LENGTH[role] || !HAS_LETTER.test(password) || !HAS_DIGIT.test(password)) {
    return passwordPolicyMessage(role);
  }
  return null;
}

export function isPasswordStrong(password: unknown, role: PasswordRole = "viewer"): password is string {
  return passwordPolicyError(password, role) === null;
}

export function assertPasswordPolicy(password: unknown, role: PasswordRole): asserts password is string {
  const error = passwordPolicyError(password, role);
  if (error) throw new ValidationError(error);
}
