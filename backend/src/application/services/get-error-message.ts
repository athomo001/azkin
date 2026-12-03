// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
/**
 * Extrae un mensaje legible de un valor de tipo `unknown` capturado en un `catch`, respetando
 * `strict` en vez de recurrir a `catch (err: any) { err.message }` en cada punto.
 */
export function getErrorMessage(err: unknown, fallback = "Error desconocido"): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  return fallback;
}
