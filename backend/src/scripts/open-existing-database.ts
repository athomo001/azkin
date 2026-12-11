// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import fs from "fs";
import { openDatabase } from "../infrastructure/persistence/sqlite/open-database";
import { SqliteDb } from "../infrastructure/persistence/sqlite/sqlite-db";

/**
 * Abre la base para un script de mantenimiento. A diferencia del arranque, nunca crea una base
 * nueva: si el archivo no existe, la ruta está mal (o el backend nunca arrancó) y escribir en una
 * base vacía solo escondería el error. Puede correr con el backend encendido (WAL).
 */
export function openExistingDatabase(dbPath: string): SqliteDb {
  if (!fs.existsSync(dbPath)) {
    throw new Error(`No existe la base SQLite en ${dbPath}. Indica la ruta con --db-path o AZKIN_SQLITE_PATH.`);
  }
  return openDatabase({ path: dbPath }).db;
}
