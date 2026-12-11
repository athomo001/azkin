// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { SqliteDb } from "../sqlite-db";

export type SeriesKind = "monitor" | "federated_link";

/**
 * Clave numérica de la serie de heartbeats de un monitor o vínculo federado; la crea si no
 * existe. Un solo INSERT … ON CONFLICT … RETURNING: devuelve la clave en ambos casos.
 * `refId` ya debe venir normalizado.
 */
export function seriesKeyFor(db: SqliteDb, kind: SeriesKind, refId: string): number {
  const row = db.get<{ key: number; kind: SeriesKind }>(
    `INSERT INTO series (kind, ref_id) VALUES (?, ?)
     ON CONFLICT (ref_id) DO UPDATE SET ref_id = excluded.ref_id
     RETURNING key, kind`,
    [kind, refId],
  )!;
  if (row.kind !== kind) throw new Error(`La serie ${refId} ya existe como ${row.kind}, no como ${kind}`);
  return row.key;
}
