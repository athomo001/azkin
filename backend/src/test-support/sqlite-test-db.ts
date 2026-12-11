// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { SqliteDb } from "../infrastructure/persistence/sqlite/sqlite-db";
import { applySchemaMigrations, loadSchemaMigrations } from "../infrastructure/persistence/sqlite/schema-migrations";

/** Base SQLite en memoria con el esquema completo aplicado. Cerrarla al terminar el test. */
export function openTestDb(): SqliteDb {
  const db = SqliteDb.open(":memory:");
  applySchemaMigrations(db, loadSchemaMigrations());
  return db;
}
