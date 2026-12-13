// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import path from "path";
import cron from "node-cron";
import { getErrorMessage } from "../../../application/services/get-error-message";
import { logger } from "../../logger";
import { backupDatabase, purgeExpired, runDailyMaintenance } from "./maintenance";
import { SqliteDb } from "./sqlite-db";

export interface DatabaseJobsOptions {
  /** Copias diarias que se conservan (`AZKIN_DB_BACKUP_KEEP`); 0 = sin copias. */
  backupKeep: number;
  /** Carpeta de las copias: `backups/` junto al archivo de la base. */
  backupDir: string;
}

/** Carpeta por defecto de las copias diarias: `<carpeta de la base>/backups`. */
export function defaultBackupDir(dbPath: string): string {
  return path.join(path.dirname(dbPath), "backups");
}

/**
 * Tareas periódicas de la base (spec 10 §3.5 y §3.7):
 * - cada 5 minutos, la purga de lo vencido (reemplazo de los índices TTL de MongoDB);
 * - a las 03:23, el mantenimiento diario (vacuum incremental, `optimize`, checkpoint del WAL);
 * - a las 03:41, la copia diaria de la base con retención.
 * Las horas no coinciden con la purga de auditoría (03:17). Una tarea no arranca si la anterior
 * del mismo tipo sigue corriendo. Devuelve una función que las detiene.
 */
export function scheduleDatabaseJobs(db: SqliteDb, options: DatabaseJobsOptions): () => Promise<void> {
  const guarded = (name: string, job: () => Promise<void> | void) => {
    let running = false;
    return () => {
      if (running) return;
      running = true;
      Promise.resolve()
        .then(job)
        .catch((err) => logger.error(`[Base de datos] Falló ${name}: ${getErrorMessage(err)}`))
        .finally(() => {
          running = false;
        });
    };
  };

  // Sin log en cada pasada: corre cada 5 minutos y casi siempre borra algo (heartbeats de hace 30 días).
  const purge = guarded("la purga de lo vencido", async () => {
    await purgeExpired(db);
  });
  const maintenance = guarded("el mantenimiento diario", () => runDailyMaintenance(db));
  const backup = guarded("la copia diaria", async () => {
    const result = await backupDatabase(db, options.backupDir, options.backupKeep);
    if (result) logger.info(`[Base de datos] Copia diaria en ${result.file}${result.removed.length ? ` (${result.removed.length} antiguas borradas)` : ""}`);
  });

  const tasks = [
    cron.schedule("*/5 * * * *", purge),
    cron.schedule("23 3 * * *", maintenance),
    cron.schedule("41 3 * * *", backup),
  ];
  return async () => {
    await Promise.all(tasks.map((task) => task.stop()));
  };
}
