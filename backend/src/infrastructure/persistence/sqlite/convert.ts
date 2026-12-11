// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import type { SQLOutputValue } from "node:sqlite";

/**
 * Conversión entre los tipos del dominio y las columnas de SQLite. Solo los repositorios las usan:
 * fechas como milisegundos UTC (`INTEGER`), booleanos como 0/1 y objetos o arreglos como texto JSON.
 */

export function toMs(date: Date): number;
export function toMs(date: Date | null | undefined): number | null;
export function toMs(date: Date | null | undefined): number | null {
  if (date === null || date === undefined) return null;
  const ms = date.getTime();
  if (Number.isNaN(ms)) throw new Error("Fecha inválida: no se puede guardar");
  return ms;
}

export function fromMs(value: SQLOutputValue): Date | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" && typeof value !== "bigint") {
    throw new Error(`Se esperaba una fecha en milisegundos y llegó ${typeof value}`);
  }
  return new Date(Number(value));
}

/** Igual que `fromMs` para columnas `NOT NULL`. */
export function fromMsRequired(value: SQLOutputValue): Date {
  const date = fromMs(value);
  if (!date) throw new Error("Fecha obligatoria vacía en la base");
  return date;
}

export function toBool(value: boolean | null | undefined): number {
  return value ? 1 : 0;
}

export function fromBool(value: SQLOutputValue): boolean {
  return value === 1 || value === 1n;
}

/** Texto JSON para una columna con `CHECK (json_valid(...))`. `undefined` se guarda como `null`. */
export function toJson(value: unknown): string {
  return JSON.stringify(value === undefined ? null : value);
}

/** Lee una columna JSON; si es `NULL` devuelve `fallback`. Un JSON roto es un error, no un valor vacío. */
export function fromJson<T>(value: SQLOutputValue, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value !== "string") throw new Error(`Se esperaba texto JSON y llegó ${typeof value}`);
  return JSON.parse(value) as T;
}
