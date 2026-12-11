// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial

export type SqlValue = string | number | null;

/**
 * Arma la cláusula SET de una edición parcial con placeholders posicionales: las claves con
 * valor `undefined` no se tocan (mismo criterio que `$set` en Mongoose). Las claves son nombres
 * de columna escritos en el código, nunca datos de la petición.
 */
export function setClause(values: Record<string, SqlValue | undefined>): { sql: string; params: SqlValue[] } {
  const entries = Object.entries(values).filter((entry): entry is [string, SqlValue] => entry[1] !== undefined);
  if (entries.length === 0) throw new Error("setClause: no hay columnas para actualizar");
  return {
    sql: entries.map(([column]) => `${column} = ?`).join(", "),
    params: entries.map(([, value]) => value),
  };
}
