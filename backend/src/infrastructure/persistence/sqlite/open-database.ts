// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import fs from "fs";
import { applySchemaMigrations, loadSchemaMigrations } from "./schema-migrations";
import { SqliteDb } from "./sqlite-db";

export interface OpenDatabaseOptions {
  /** Archivo de la base (`env.sqlitePath`). */
  path: string;
  /**
   * `AZKIN_MONGO_URI`, si sigue definida: activa la guardia de arranque. Solo importa si está
   * presente; `compose.yaml` la define mientras el `.env` tenga `AZKIN_MONGO_APP_PASSWORD`.
   */
  mongoUri?: string;
}

export interface OpenDatabaseResult {
  db: SqliteDb;
  /** Versiones de esquema aplicadas en esta apertura (vacío si ya estaba al día). */
  appliedMigrations: number[];
}

/** La base todavía no existe pero la instancia viene de 1.x: hay que migrar antes de arrancar. */
export class MigrationRequiredError extends Error {
  constructor(dbPath: string) {
    super(
      `No existe la base SQLite (${dbPath}) y AZKIN_MONGO_URI sigue definida: esta instancia viene de Azkin 1.x. ` +
        "Corre primero la migración de MongoDB a SQLite (docs/instalacion-docker.md, sección «Actualizar de 1.x a 2.0»). " +
        "Si es una instalación nueva, quita del .env AZKIN_MONGO_URI y las demás variables AZKIN_MONGO_* " +
        "(con Docker Compose, la presencia de AZKIN_MONGO_APP_PASSWORD es la que la define).",
    );
    this.name = "MigrationRequiredError";
  }
}

/**
 * Abre la base del backend y la deja al día con las migraciones de esquema.
 *
 * Guardia de arranque (spec 10 §3.6): si el archivo no existe y `AZKIN_MONGO_URI` está definida,
 * no se crea una base vacía — se arrancaría "sin datos" y el Admin creería haberlos perdido.
 */
export function openDatabase(options: OpenDatabaseOptions): OpenDatabaseResult {
  if (options.path !== ":memory:" && options.mongoUri && !fs.existsSync(options.path)) {
    throw new MigrationRequiredError(options.path);
  }
  const db = SqliteDb.open(options.path);
  try {
    return { db, appliedMigrations: applySchemaMigrations(db, loadSchemaMigrations()) };
  } catch (err) {
    db.close();
    throw err;
  }
}
