// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
/**
 * Doble de prueba parcial: el test implementa solo los métodos que su caso usa, con sus tipos
 * verificados. Un método no implementado queda `undefined` y falla al llamarse.
 */
export function stub<T>(members: Partial<T>): T {
  return members as T;
}
