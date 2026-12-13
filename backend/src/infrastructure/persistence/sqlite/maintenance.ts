// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import fs from "fs";
import path from "path";
import { DEBUG_TRACE_TTL_DAYS } from "../../../application/ports/repositories/monitor-debug-trace-repository";
import { SqliteDb } from "./sqlite-db";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Días que se guardan los heartbeats propios y federados (en 1.x, el TTL de MongoDB). */
export const HEARTBEAT_RETENTION_DAYS = 30;

/** Días que se guarda un hallazgo de CVE resuelto o ignorado después de su último cambio. */
export const CLOSED_FINDING_RETENTION_DAYS = 365;

/** Filas que borra cada sentencia de la purga, para no bloquear el event loop con una sola grande. */
export const PURGE_BATCH_SIZE = 5000;

interface PurgeRule {
  table: string;
  /** Columnas que identifican la fila: `rowid`, o la clave en las tablas WITHOUT ROWID. */
  key: string;
  /** Condición de vencimiento con el parámetro `:cutoff` (ms). */
  where: string;
  cutoff: (now: number) => number;
}

/**
 * Reemplazo de los índices TTL de MongoDB (spec 10 §3.5). La auditoría no está aquí: tiene su propia
 * purga diaria por `AZKIN_AUDIT_RETENTION_DAYS`.
 */
const PURGE_RULES: readonly PurgeRule[] = [
  { table: "heartbeats", key: "series_key, ts", where: "ts < :cutoff", cutoff: (now) => now - HEARTBEAT_RETENTION_DAYS * DAY_MS },
  { table: "federated_heartbeats", key: "series_key, ts", where: "ts < :cutoff", cutoff: (now) => now - HEARTBEAT_RETENTION_DAYS * DAY_MS },
  { table: "monitor_debug_traces", key: "rowid", where: "ts < :cutoff", cutoff: (now) => now - DEBUG_TRACE_TTL_DAYS * DAY_MS },
  { table: "auth_sessions", key: "rowid", where: "expires_at <= :cutoff", cutoff: (now) => now },
  { table: "federation_enrollment_tokens", key: "rowid", where: "expires_at <= :cutoff", cutoff: (now) => now },
  { table: "attempt_throttles", key: "rowid", where: "expires_at <= :cutoff", cutoff: (now) => now },
  { table: "cpe_lookup_cache", key: "query", where: "expires_at <= :cutoff", cutoff: (now) => now },
  // Hallazgos cerrados (resueltos o ignorados) sin cambios en un año (spec 10 §11.3).
  {
    table: "cve_findings",
    key: "rowid",
    where: "status IN ('resolved', 'ignored') AND updated_at < :cutoff",
    cutoff: (now) => now - CLOSED_FINDING_RETENTION_DAYS * DAY_MS,
  },
];

const yieldToEventLoop = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/**
 * Borra lo vencido de cada tabla en tandas de `batchSize` filas, cediendo el event loop entre tanda
 * y tanda. Devuelve cuántas filas borró por tabla.
 */
export async function purgeExpired(db: SqliteDb, now: number = Date.now(), batchSize: number = PURGE_BATCH_SIZE): Promise<Record<string, number>> {
  const deleted: Record<string, number> = {};
  for (const rule of PURGE_RULES) {
    const sql = `DELETE FROM ${rule.table} WHERE (${rule.key}) IN (SELECT ${rule.key} FROM ${rule.table} WHERE ${rule.where} LIMIT :limit)`;
    const params = { cutoff: rule.cutoff(now), limit: batchSize };
    let total = 0;
    for (;;) {
      const { changes } = db.run(sql, params);
      total += changes;
      if (changes < batchSize) break;
      await yieldToEventLoop();
    }
    deleted[rule.table] = total;
  }
  return deleted;
}

/**
 * Mantenimiento diario, en horario de poca carga: devuelve al disco hasta 2.000 páginas libres,
 * actualiza las estadísticas del planificador de consultas y vacía el WAL al archivo principal.
 */
export function runDailyMaintenance(db: SqliteDb): void {
  db.exec("PRAGMA incremental_vacuum(2000)");
  db.exec("PRAGMA optimize");
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
}

const BACKUP_FILE_PATTERN = /^azkin-(\d{8})\.db$/;

function backupFileName(now: Date): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  return `azkin-${y}${m}${d}.db`;
}

export interface DatabaseBackupResult {
  file: string;
  removed: string[];
}

/**
 * Copia diaria de la base en `dir/azkin-AAAAMMDD.db` (fecha UTC) y borra las más viejas hasta dejar
 * `keep`. Se escribe en un archivo temporal y se renombra al final: una copia a medias nunca queda
 * con el nombre definitivo. Si ya existe la de hoy, se reemplaza.
 *
 * Copiar `azkin.db` a mano con el backend corriendo no es seguro (faltaría el `-wal`): para una
 * copia manual, usar estos archivos o `sqlite3 azkin.db ".backup copia.db"`.
 */
export async function backupDatabase(db: SqliteDb, dir: string, keep: number, now: Date = new Date()): Promise<DatabaseBackupResult | null> {
  if (keep <= 0) return null;
  fs.mkdirSync(dir, { recursive: true });

  const file = path.join(dir, backupFileName(now));
  const temp = `${file}.partial`;
  fs.rmSync(temp, { force: true });
  try {
    await db.backupTo(temp);
    fs.renameSync(temp, file);
  } catch (err) {
    fs.rmSync(temp, { force: true });
    throw err;
  }

  const existing = fs
    .readdirSync(dir)
    .filter((name) => BACKUP_FILE_PATTERN.test(name))
    .sort()
    .reverse();
  const removed = existing.slice(keep);
  for (const name of removed) fs.rmSync(path.join(dir, name), { force: true });
  return { file, removed };
}
