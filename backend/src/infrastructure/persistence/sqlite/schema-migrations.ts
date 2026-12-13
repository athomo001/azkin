// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import fs from "fs";
import path from "path";
import { SqliteDb } from "./sqlite-db";

export interface SchemaMigration {
  version: number;
  name: string;
  sql: string;
}

/** `NNN-nombre.sql`: tres dígitos de versión y un nombre en minúsculas con guiones. */
const FILE_PATTERN = /^(\d{3})-([a-z0-9-]+)\.sql$/;

export const MIGRATIONS_DIR = path.join(__dirname, "migrations");

/**
 * Lee las migraciones de `dir` ordenadas por versión. Exige versiones consecutivas desde 1: un hueco
 * o una versión repetida es un error de empaquetado y no debe llegar a aplicarse.
 */
export function loadSchemaMigrations(dir: string = MIGRATIONS_DIR): SchemaMigration[] {
  const migrations = fs
    .readdirSync(dir)
    .map((file) => {
      const match = FILE_PATTERN.exec(file);
      if (!match) return null;
      return { version: Number(match[1]), name: match[2], sql: fs.readFileSync(path.join(dir, file), "utf8") };
    })
    .filter((m): m is SchemaMigration => m !== null)
    .sort((a, b) => a.version - b.version);

  migrations.forEach((migration, index) => {
    if (migration.version !== index + 1) {
      throw new Error(`Migraciones de esquema: se esperaba la versión ${index + 1} y se encontró ${migration.version} (${migration.name})`);
    }
  });
  return migrations;
}

/**
 * Aplica las migraciones pendientes, cada una en su propia transacción, y devuelve las versiones
 * aplicadas. Si la base tiene una versión que este código no conoce (se volvió a una imagen
 * anterior sobre una base más nueva), falla en vez de arrancar con un esquema que no entiende.
 */
export function applySchemaMigrations(db: SqliteDb, migrations: SchemaMigration[]): number[] {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version    INTEGER PRIMARY KEY,
    name       TEXT    NOT NULL,
    applied_at INTEGER NOT NULL
  ) STRICT`);

  const applied = new Set(db.all<{ version: number }>("SELECT version FROM schema_migrations").map((row) => row.version));
  const known = new Set(migrations.map((m) => m.version));
  const unknown = [...applied].filter((version) => !known.has(version));
  if (unknown.length > 0) {
    throw new Error(
      `La base tiene migraciones de esquema que esta versión de Azkin no conoce (${unknown.join(", ")}). ` +
        "Probablemente se volvió a una imagen anterior: usa la versión con la que se creó la base.",
    );
  }

  const done: number[] = [];
  for (const migration of migrations) {
    if (applied.has(migration.version)) continue;
    db.transaction(() => {
      db.exec(migration.sql);
      db.run("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)", [migration.version, migration.name, Date.now()]);
    });
    done.push(migration.version);
  }
  return done;
}
