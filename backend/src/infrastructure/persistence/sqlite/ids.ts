// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { randomBytes } from "crypto";

/**
 * IDs de 24 caracteres hexadecimales con el mismo esquema que el ObjectId de MongoDB: 4 bytes de
 * segundos desde 1970, 5 bytes aleatorios por proceso y un contador de 3 bytes. Así los IDs que ya
 * existen se copian tal cual (URLs, API keys, respaldos, vínculos de federación) y ordenar por ID
 * sigue siendo ordenar por fecha de creación.
 */
const PROCESS_UNIQUE = randomBytes(5);
let counter = randomBytes(3).readUIntBE(0, 3);

const ID_PATTERN = /^[0-9a-fA-F]{24}$/;

export function newId(now: number = Date.now()): string {
  const buffer = Buffer.alloc(12);
  buffer.writeUInt32BE(Math.floor(now / 1000) >>> 0, 0);
  PROCESS_UNIQUE.copy(buffer, 4);
  counter = (counter + 1) % 0x1000000;
  buffer.writeUIntBE(counter, 9, 3);
  return buffer.toString("hex");
}

/**
 * Acepta lo mismo que `Types.ObjectId.isValid` para un texto de 24 caracteres: hexadecimal en
 * mayúsculas o minúsculas. Los IDs se guardan en minúsculas: usar `normalizeId` antes de consultar.
 */
export function isValidId(value: unknown): value is string {
  return typeof value === "string" && ID_PATTERN.test(value);
}

/** ID en minúsculas, como lo guarda la base; `null` si no es un ID válido. */
export function normalizeId(value: unknown): string | null {
  return isValidId(value) ? value.toLowerCase() : null;
}

/** Fecha de creación codificada en el ID (precisión de segundos). */
export function idTimestamp(id: string): Date {
  return new Date(parseInt(id.slice(0, 8), 16) * 1000);
}

/**
 * ID normalizado para guardar o consultar; lanza si no es válido. Equivale al `new Types.ObjectId(x)`
 * de 1.x, que también fallaba con un ID mal formado en vez de guardar basura.
 */
export function requireId(value: unknown, field = "id"): string {
  const id = normalizeId(value);
  if (!id) throw new Error(`${field} no es un ID válido: ${String(value)}`);
  return id;
}
