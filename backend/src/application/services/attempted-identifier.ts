// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial

const MAX_LENGTH = 100;

/**
 * Lo que se guarda en la auditoría de un login con un identificador que no existe (QA-051). A
 * veces lo escrito es la contraseña puesta en el campo equivocado, así que no se guarda entero:
 * de un email queda el inicio y el dominio (útil para ver ataques a un dominio); de otra cosa,
 * las dos primeras letras y el largo.
 */
export function maskUnknownIdentifier(identifier: string): string {
  const value = identifier.trim().slice(0, MAX_LENGTH);
  const at = value.lastIndexOf("@");
  if (at > 0 && at < value.length - 1) {
    return `${value.slice(0, Math.min(2, at))}***@${value.slice(at + 1)}`;
  }
  return `${value.slice(0, 2)}*** (${value.length} caracteres)`;
}

/** Identificador de una cuenta que sí existe: se guarda tal cual, acotado. */
export function boundIdentifier(identifier: string): string {
  return identifier.trim().slice(0, MAX_LENGTH);
}
