// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import fs from "fs";
import { ObjectId } from "mongodb";
import { SqliteDb } from "../../infrastructure/persistence/sqlite/sqlite-db";
import { applySchemaMigrations, loadSchemaMigrations } from "../../infrastructure/persistence/sqlite/schema-migrations";
import { seriesKeyFor, SeriesKind } from "../../infrastructure/persistence/sqlite/repositories/series";
import { SINGLETON_IDS } from "../../infrastructure/persistence/sqlite/repositories/singleton-ids";
import { DEBUG_TRACE_TTL_DAYS } from "../../application/ports/repositories/monitor-debug-trace-repository";
import { HEARTBEAT_RETENTION_DAYS } from "../../infrastructure/persistence/sqlite/maintenance";
import * as convert from "./convert";
import { Row, SqlValue } from "./convert";
import { MongoDoc, MongoFilter, MongoSource } from "./mongo-source";
import { TimestampShifter } from "./timestamp-shifter";
import { CheckResult, HeartbeatStats, MonitorBeatStats, verifyMigration } from "./verify";

const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_SAMPLE = 50;
const SAMPLE_RATE = 0.01;

export interface MigrationOptions {
  /** Archivo final (`AZKIN_SQLITE_PATH`). */
  targetPath: string;
  dryRun: boolean;
  /** Filas por transacción. */
  batchSize: number;
  /** Dónde escribir el informe JSON. */
  reportPath: string;
  /** Clave de cifrado en reposo (64 hex) para verificar los secretos; null si no hay. */
  encryptionKey: string | null;
  /** Instante de referencia (vencimientos y verificación de uptime). */
  now?: number;
  log?: (message: string) => void;
  /** Para tests: aleatoriedad de la muestra. */
  random?: () => number;
}

export interface TableReport {
  /** Documentos en Mongo. */
  source: number;
  /** Filas escritas en SQLite. */
  copied: number;
  /** Documentos que no se migran, por motivo. */
  skipped: Record<string, number>;
}

export interface MigrationReport {
  tool: "migrate-mongo-to-sqlite";
  dryRun: boolean;
  target: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  tables: Record<string, TableReport>;
  /** Heartbeats con el mismo milisegundo que el anterior del mismo monitor, corridos 1 ms. */
  heartbeatTimestampsShifted: number;
  checks: CheckResult[];
  ok: boolean;
  error?: string;
}

export type MigrationStatus = "already-migrated" | "migrated" | "dry-run-ok" | "failed";

export interface MigrationOutcome {
  status: MigrationStatus;
  report: MigrationReport | null;
  message: string;
}

/** Muestra de filas para la comparación campo a campo (§5.3, "muestra profunda"). */
export interface SampledRow {
  table: string;
  where: Record<string, SqlValue>;
  expected: Row;
}

/** Archivos auxiliares de una base SQLite en WAL. */
function sqliteFiles(file: string): string[] {
  return [file, `${file}-wal`, `${file}-shm`, `${file}-journal`];
}

function removeSqliteFiles(file: string): void {
  for (const f of sqliteFiles(file)) fs.rmSync(f, { force: true });
}

/** ¿La base de `file` es el resultado de una migración terminada? */
function readCompletedMigration(file: string): number | null {
  const db = SqliteDb.open(file);
  try {
    const hasMeta = db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'migration_meta'")!.n > 0;
    if (!hasMeta) return null;
    return db.get<{ completed_at: number }>("SELECT completed_at FROM migration_meta WHERE id = 1")?.completed_at ?? null;
  } finally {
    db.close();
  }
}

/**
 * Migración completa de MongoDB 1.x a SQLite (spec 10 §5.2). Nunca escribe en Mongo: si algo
 * falla, borra el archivo a medio hacer y la instalación anterior queda intacta.
 */
export async function migrateMongoToSqlite(source: MongoSource, options: MigrationOptions): Promise<MigrationOutcome> {
  const log = options.log ?? (() => undefined);

  // 1. Idempotente: una base ya migrada no se toca. Una base que existe pero no salió de una
  //    migración terminada (p. ej. el backend 2.0 arrancó vacío) tampoco: no se pisan datos.
  if (fs.existsSync(options.targetPath)) {
    const completedAt = readCompletedMigration(options.targetPath);
    if (completedAt !== null) {
      return { status: "already-migrated", report: null, message: `La base ya está migrada (${new Date(completedAt).toISOString()}): no se hizo nada.` };
    }
    return {
      status: "failed",
      report: null,
      message: `Ya existe ${options.targetPath} y no proviene de una migración terminada. No se sobrescribe: muévela o bórrala si sabes que está vacía.`,
    };
  }

  // 2. Restos de un intento anterior: se empieza de cero.
  const workPath = `${options.targetPath}.${options.dryRun ? "dry-run" : "migrating"}`;
  removeSqliteFiles(workPath);

  const migrator = new Migrator(source, workPath, options, log);
  try {
    const report = await migrator.run();
    fs.writeFileSync(options.reportPath, JSON.stringify(report, null, 2));
    if (!report.ok) {
      removeSqliteFiles(workPath);
      return { status: "failed", report, message: `La verificación falló; no se creó ${options.targetPath}. Detalle en ${options.reportPath}.` };
    }
    if (options.dryRun) {
      removeSqliteFiles(workPath);
      return { status: "dry-run-ok", report, message: `Prueba en seco correcta (${report.durationMs} ms). Informe en ${options.reportPath}.` };
    }
    // 8. Renombrar es atómico: azkin.db aparece completa y verificada, o no aparece.
    fs.renameSync(workPath, options.targetPath);
    return { status: "migrated", report, message: `Migración terminada en ${report.durationMs} ms. Informe en ${options.reportPath}.` };
  } catch (err) {
    migrator.closeQuietly();
    removeSqliteFiles(workPath);
    const message = err instanceof Error ? err.message : String(err);
    const report = migrator.failedReport(message);
    fs.writeFileSync(options.reportPath, JSON.stringify(report, null, 2));
    return { status: "failed", report, message: `La migración falló: ${message.replace(/\.+$/, "")}. Mongo no se modificó.` };
  }
}

class Migrator {
  private db: SqliteDb | null = null;
  private readonly now: number;
  private readonly startedAt = Date.now();
  private readonly random: () => number;
  private readonly tables: Record<string, TableReport> = {};
  private readonly samples: SampledRow[] = [];
  private readonly shifter = { total: 0 };
  /** _id original de cada monitor copiado (para pedir sus heartbeats por el índice). */
  private readonly monitorIds = new Map<string, unknown>();
  private readonly linkIds = new Map<string, unknown>();
  private readonly beatStats = new Map<string, MonitorBeatStats>();
  private readonly fedBeatStats = new Map<string, HeartbeatStats>();

  constructor(
    private readonly source: MongoSource,
    private readonly workPath: string,
    private readonly options: MigrationOptions,
    private readonly log: (message: string) => void,
  ) {
    this.now = options.now ?? Date.now();
    this.random = options.random ?? Math.random;
  }

  async run(): Promise<MigrationReport> {
    // 3. Base nueva con el esquema.
    this.db = SqliteDb.open(this.workPath);
    applySchemaMigrations(this.db, loadSchemaMigrations());
    // La copia de un volumen grande no necesita esperar al disco en cada transacción: si se
    // corta, el archivo se descarta entero.
    this.db.exec("PRAGMA synchronous = OFF");

    // 4. Copia en orden.
    await this.copySingletons();
    await this.copy("users", "users", convert.userRow);
    await this.copy("apikeys", "api_keys", convert.apiKeyRow);
    await this.copy("notifications", "notifications", convert.notificationRow);
    await this.copy("monitors", "monitors", (doc) => {
      const row = convert.monitorRow(doc);
      this.monitorIds.set(row.id as string, doc._id);
      return row;
    }, { afterRow: (row) => this.addSeries("monitor", row.id as string) });
    await this.copy("maintenancewindows", "maintenance_windows", convert.maintenanceWindowRow);
    await this.copy("reportdefinitions", "report_definitions", convert.reportDefinitionRow);
    await this.copy("federatedinstances", "federated_instances", convert.federatedInstanceRow);
    await this.copy("federatedmonitorlinks", "federated_monitor_links", (doc) => {
      const row = convert.federatedMonitorLinkRow(doc);
      this.linkIds.set(row.id as string, doc._id);
      return row;
    }, { afterRow: (row) => this.addSeries("federated_link", row.id as string) });

    const nowDate = new Date(this.now);
    await this.copy("federationenrollmenttokens", "federation_enrollment_tokens", convert.enrollmentTokenRow, {
      filter: { expiresAt: { $gt: nowDate } },
      skipped: { vencidos: { expiresAt: { $lte: nowDate } } },
    });
    await this.copy("authsessions", "auth_sessions", convert.authSessionRow, {
      filter: { expiresAt: { $gt: nowDate } },
      skipped: { vencidas: { expiresAt: { $lte: nowDate } } },
    });
    await this.copy("attempt_throttles", "attempt_throttles", convert.attemptThrottleRow, {
      filter: { expiresAt: { $gt: nowDate } },
      skipped: { vencidos: { expiresAt: { $lte: nowDate } } },
      where: (row) => ({ key: row.key as string }),
    });
    await this.copyAuditLogs();
    await this.copy("backups", "backups", convert.backupRow);
    const traceCutoff = new Date(this.now - DEBUG_TRACE_TTL_DAYS * DAY_MS);
    await this.copy("monitor_debug_traces", "monitor_debug_traces", (doc) =>
      convert.debugTraceRow(doc, convert.requireHex(doc.monitorId, "monitor_debug_traces", doc._id, "monitorId")), {
      filter: { timestamp: { $gte: traceCutoff } },
      skipped: { vencidas: { timestamp: { $lt: traceCutoff } } },
      where: "rowid",
    });
    await this.copyHeartbeats();
    await this.copyFederatedHeartbeats();

    // 7. Verificación.
    this.log("Verificando…");
    const checks = await verifyMigration({
      db: this.db,
      source: this.source,
      now: this.now,
      tables: this.tables,
      samples: this.samples,
      beatStats: this.beatStats,
      fedBeatStats: this.fedBeatStats,
      monitorIds: this.monitorIds,
      encryptionKey: this.options.encryptionKey,
      random: this.random,
    });
    const ok = checks.every((c) => c.ok);

    if (ok) {
      // 8. Marca de migración terminada (dentro del archivo, antes del renombrado atómico).
      const finishedAt = Date.now();
      this.db.exec(`CREATE TABLE migration_meta (
        id            INTEGER PRIMARY KEY CHECK (id = 1),
        started_at    INTEGER NOT NULL,
        completed_at  INTEGER NOT NULL,
        report        TEXT    NOT NULL CHECK (json_valid(report))
      ) STRICT`);
      const summary = { tables: this.tables, heartbeatTimestampsShifted: this.shifter.total };
      this.db.run("INSERT INTO migration_meta (id, started_at, completed_at, report) VALUES (1, ?, ?, ?)", [
        this.startedAt,
        finishedAt,
        JSON.stringify(summary),
      ]);
      this.db.exec("PRAGMA synchronous = FULL");
      this.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    }
    this.db.close();
    this.db = null;
    if (ok) fsyncFile(this.workPath);

    return this.buildReport(checks, ok);
  }

  closeQuietly(): void {
    try {
      this.db?.close();
    } catch {
      // ya cerrada o a medio abrir: se borra el archivo igual
    }
    this.db = null;
  }

  failedReport(error: string): MigrationReport {
    return { ...this.buildReport([], false), error };
  }

  private buildReport(checks: CheckResult[], ok: boolean): MigrationReport {
    const finished = Date.now();
    return {
      tool: "migrate-mongo-to-sqlite",
      dryRun: this.options.dryRun,
      target: this.options.targetPath,
      startedAt: new Date(this.startedAt).toISOString(),
      finishedAt: new Date(finished).toISOString(),
      durationMs: finished - this.startedAt,
      tables: this.tables,
      heartbeatTimestampsShifted: this.shifter.total,
      checks,
      ok,
    };
  }

  private get database(): SqliteDb {
    if (!this.db) throw new Error("La base de destino no está abierta");
    return this.db;
  }

  // ── Escritura ──────────────────────────────────────────────────────────────────────────

  /** INSERT de una fila; las claves `undefined` se omiten (la columna toma su DEFAULT). */
  private insert(table: string, row: Row, orIgnore = false): { changes: number; rowid: number } {
    const entries = Object.entries(row).filter((e): e is [string, SqlValue] => e[1] !== undefined);
    const columns = entries.map(([c]) => (c === "group" || c === "trigger" ? `"${c}"` : c));
    const sql = `INSERT ${orIgnore ? "OR IGNORE " : ""}INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`;
    try {
      const result = this.database.run(sql, entries.map(([, v]) => v));
      return { changes: Number(result.changes), rowid: Number(result.lastInsertRowid) };
    } catch (err) {
      const id = row.id ?? row.key ?? "";
      throw new Error(`No se pudo escribir en ${table}${id ? ` (${id})` : ""}: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
    }
  }

  private addSeries(kind: SeriesKind, refId: string): void {
    seriesKeyFor(this.database, kind, refId);
  }

  private table(name: string): TableReport {
    this.tables[name] ??= { source: 0, copied: 0, skipped: {} };
    return this.tables[name];
  }

  private sampleRateFor(total: number): number {
    if (total <= 0) return 0;
    return Math.min(1, Math.max(MIN_SAMPLE, Math.ceil(total * SAMPLE_RATE)) / total);
  }

  private maybeSample(table: string, rate: number, row: Row, where: Record<string, SqlValue>): void {
    if (rate > 0 && this.random() < rate) this.samples.push({ table, where, expected: row });
  }

  /**
   * Copia una colección en transacciones de `batchSize` filas. `filter` selecciona lo que se
   * migra; `skipped` cuenta, con consultas aparte, lo que se deja afuera y por qué (así la
   * verificación puede comprobar que origen = copiados + omitidos).
   */
  private async copy(
    collection: string,
    table: string,
    toRow: (doc: MongoDoc) => Row,
    opts: {
      filter?: MongoFilter;
      skipped?: Record<string, MongoFilter>;
      where?: ((row: Row) => Record<string, SqlValue>) | "rowid";
      afterRow?: (row: Row) => void;
    } = {},
  ): Promise<void> {
    const report = this.table(table);
    report.source = await this.source.count(collection, {});
    for (const [reason, filter] of Object.entries(opts.skipped ?? {})) {
      report.skipped[reason] = (report.skipped[reason] ?? 0) + (await this.source.count(collection, filter));
    }
    const rate = this.sampleRateFor(report.source);
    const flush = (batch: Row[]) =>
      this.database.transaction(() => {
        for (const row of batch) {
          const { rowid } = this.insert(table, row);
          opts.afterRow?.(row);
          const where = opts.where === "rowid" ? { rowid } : opts.where ? opts.where(row) : { id: row.id as string };
          this.maybeSample(table, rate, row, where);
        }
      });

    let batch: Row[] = [];
    for await (const doc of this.source.find(collection, opts.filter ?? {}, { batchSize: this.options.batchSize })) {
      batch.push(toRow(doc));
      if (batch.length >= this.options.batchSize) {
        flush(batch);
        report.copied += batch.length;
        batch = [];
      }
    }
    if (batch.length > 0) {
      flush(batch);
      report.copied += batch.length;
    }
    this.log(`${table}: ${report.copied} de ${report.source}`);
  }

  private async copySingletons(): Promise<void> {
    const singletons: [string, string, string, (doc: MongoDoc, id: string) => Row][] = [
      ["appsmtpsettings", "app_smtp_settings", SINGLETON_IDS.appSmtpSettings, convert.appSmtpSettingsRow],
      ["monitoringenginesettings", "monitoring_engine_settings", SINGLETON_IDS.monitoringEngineSettings, convert.monitoringEngineSettingsRow],
      ["federationsettings", "federation_settings", SINGLETON_IDS.federationSettings, convert.federationSettingsRow],
      ["thememodesettings", "theme_mode_settings", SINGLETON_IDS.themeModeSettings, convert.themeModeSettingsRow],
      ["instanceidentities", "instance_identity", SINGLETON_IDS.instanceIdentity, convert.instanceIdentityRow],
    ];
    for (const [collection, table, id, toRow] of singletons) {
      const report = this.table(table);
      report.source = await this.source.count(collection, {});
      // Solo cuenta el documento con el ID fijo; cualquier otro nunca lo leyó la aplicación.
      const doc = await this.source.findOne(collection, { _id: new ObjectId(id) });
      if (doc) {
        const row = toRow(doc, id);
        this.insert(table, row);
        this.samples.push({ table, where: { id }, expected: row });
        report.copied = 1;
      }
      const others = report.source - report.copied;
      if (others > 0) report.skipped["sin el ID fijo del singleton"] = others;
    }
  }

  private async copyAuditLogs(): Promise<void> {
    const report = this.table("audit_logs");
    report.source = await this.source.count("auditlogs", {});
    const rate = this.sampleRateFor(report.source);
    let batch: ReturnType<typeof convert.auditLogRow>[] = [];
    const flush = () => {
      this.database.transaction(() => {
        for (const { row, targetIds } of batch) {
          this.insert("audit_logs", row);
          targetIds.forEach((targetId, position) =>
            this.insert("audit_log_targets", { audit_log_id: row.id, position, target_id: targetId }),
          );
          this.maybeSample("audit_logs", rate, row, { id: row.id as string });
        }
      });
      report.copied += batch.length;
      batch = [];
    };
    for await (const doc of this.source.find("auditlogs", {}, { batchSize: this.options.batchSize })) {
      batch.push(convert.auditLogRow(doc));
      if (batch.length >= this.options.batchSize) flush();
    }
    if (batch.length > 0) flush();
    this.log(`audit_logs: ${report.copied} de ${report.source}`);
  }

  /**
   * Heartbeats monitor por monitor, por el índice {monitorId, timestamp}: ordenar toda la
   * colección time-series de una vez sería caro. Los de monitores borrados (huérfanos que la
   * TTL aún no purgó) y los de más de 30 días no se migran.
   */
  private async copyHeartbeats(): Promise<void> {
    const report = this.table("heartbeats");
    const cutoff = new Date(this.now - HEARTBEAT_RETENTION_DAYS * DAY_MS);
    const since24h = this.now - DAY_MS;
    report.source = await this.source.count("heartbeats", {});
    report.skipped.vencidos = await this.source.count("heartbeats", { timestamp: { $lt: cutoff } });
    report.skipped["de monitores borrados"] = await this.source.count("heartbeats", {
      monitorId: { $nin: [...this.monitorIds.values()] },
      timestamp: { $gte: cutoff },
    });
    report.skipped["estado inválido"] = 0;
    const rate = this.sampleRateFor(report.source);

    for (const [monitorId, rawId] of this.monitorIds) {
      const seriesKey = seriesKeyFor(this.database, "monitor", monitorId);
      const shifter = new TimestampShifter();
      const stats: MonitorBeatStats = { count: 0, minTs: null, maxTs: null, sumStatus: 0, sumPing: 0, total24h: 0, ups24h: 0, last: null };
      let batch: Row[] = [];
      const flush = () => {
        this.database.transaction(() => {
          for (const row of batch) {
            this.insert("heartbeats", row);
            this.maybeSample("heartbeats", rate, row, { series_key: seriesKey, ts: row.ts as number });
          }
        });
        report.copied += batch.length;
        batch = [];
      };
      for await (const doc of this.source.find("heartbeats", { monitorId: rawId, timestamp: { $gte: cutoff } }, { sortBy: "timestamp", batchSize: this.options.batchSize })) {
        const original = convert.ms(doc.timestamp);
        if (original === null || !convert.isValidStatus(doc.status)) {
          report.skipped["estado inválido"]++;
          continue;
        }
        const ts = shifter.next(original);
        const row = convert.heartbeatRow(doc, seriesKey, ts);
        accumulate(stats, row, since24h);
        batch.push(row);
        if (batch.length >= this.options.batchSize) flush();
      }
      if (batch.length > 0) flush();
      this.shifter.total += shifter.shifted;
      this.beatStats.set(monitorId, stats);
    }
    if (report.skipped["estado inválido"] === 0) delete report.skipped["estado inválido"];
    this.log(`heartbeats: ${report.copied} de ${report.source}`);
  }

  /** Heartbeats de pares, vínculo por vínculo. Un mismo instante repetido es un reenvío del par: se descarta. */
  private async copyFederatedHeartbeats(): Promise<void> {
    const report = this.table("federated_heartbeats");
    const cutoff = new Date(this.now - HEARTBEAT_RETENTION_DAYS * DAY_MS);
    report.source = await this.source.count("federatedheartbeats", {});
    report.skipped.vencidos = await this.source.count("federatedheartbeats", { timestamp: { $lt: cutoff } });
    report.skipped["de vínculos borrados"] = await this.source.count("federatedheartbeats", {
      federatedMonitorLinkId: { $nin: [...this.linkIds.values()] },
      timestamp: { $gte: cutoff },
    });
    report.skipped["repetidos"] = 0;
    report.skipped["estado inválido"] = 0;
    const rate = this.sampleRateFor(report.source);

    for (const [linkId, rawId] of this.linkIds) {
      const seriesKey = seriesKeyFor(this.database, "federated_link", linkId);
      const stats: HeartbeatStats = { count: 0, minTs: null, maxTs: null, sumStatus: 0, sumPing: 0 };
      let lastTs = Number.NEGATIVE_INFINITY;
      let batch: Row[] = [];
      const flush = () => {
        this.database.transaction(() => {
          for (const row of batch) {
            this.insert("federated_heartbeats", row);
            this.maybeSample("federated_heartbeats", rate, row, { series_key: seriesKey, ts: row.ts as number });
          }
        });
        report.copied += batch.length;
        batch = [];
      };
      for await (const doc of this.source.find("federatedheartbeats", { federatedMonitorLinkId: rawId, timestamp: { $gte: cutoff } }, { sortBy: "timestamp", batchSize: this.options.batchSize })) {
        const ts = convert.ms(doc.timestamp);
        if (ts === null || !convert.isValidStatus(doc.status)) {
          report.skipped["estado inválido"]++;
          continue;
        }
        if (ts === lastTs) {
          report.skipped["repetidos"]++;
          continue;
        }
        lastTs = ts;
        const row = convert.federatedHeartbeatRow(doc, seriesKey, ts);
        accumulate(stats, row, null);
        batch.push(row);
        if (batch.length >= this.options.batchSize) flush();
      }
      if (batch.length > 0) flush();
      this.fedBeatStats.set(linkId, stats);
    }
    for (const reason of ["repetidos", "estado inválido"]) if (report.skipped[reason] === 0) delete report.skipped[reason];
    this.log(`federated_heartbeats: ${report.copied} de ${report.source}`);
  }
}

/** Suma por serie, calculada sobre lo que se escribe, para compararla luego con SQL. */
function accumulate(stats: HeartbeatStats | MonitorBeatStats, row: Row, since24h: number | null): void {
  const ts = row.ts as number;
  const status = row.status as number;
  stats.count++;
  stats.minTs = stats.minTs === null ? ts : Math.min(stats.minTs, ts);
  stats.maxTs = stats.maxTs === null ? ts : Math.max(stats.maxTs, ts);
  stats.sumStatus += status;
  stats.sumPing += (row.ping as number | null) ?? 0;
  if (since24h !== null && "total24h" in stats) {
    // Mismo criterio que getSummaries: sin MAINTENANCE (3), PENDING (2) ni beats en modo debug.
    if (ts >= since24h && row.debug === 0 && status !== 2 && status !== 3) {
      stats.total24h++;
      stats.ups24h += status === 1 ? 1 : status === 4 ? 0.5 : 0;
    }
    if (!stats.last || ts >= stats.last.ts) stats.last = { ts, status, ping: (row.ping as number | null) ?? null, msg: (row.msg as string | null) ?? null };
  }
}

function fsyncFile(file: string): void {
  const fd = fs.openSync(file, "r+");
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}
