// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { computeAvailabilityStats } from "../../application/services/availability-report-calculator";
import { MonitorStatus } from "../../domain/value-objects/monitor-status";
import { HEARTBEAT_RETENTION_DAYS } from "../../infrastructure/persistence/sqlite/maintenance";
import { SqliteHeartbeatRepository } from "../../infrastructure/persistence/sqlite/repositories/sqlite-heartbeat.repository";
import { rewriteStoredSecrets } from "../../infrastructure/persistence/sqlite/rewrite-stored-secrets";
import { SqliteDb } from "../../infrastructure/persistence/sqlite/sqlite-db";
import { FieldCipher } from "../../infrastructure/security/field-cipher";
import { decryptPrivateKey } from "../../infrastructure/security/tls-key-cipher";
import { isValidStatus, ms, SqlValue } from "./convert";
import type { SampledRow, TableReport } from "./migrate";
import { TimestampShifter } from "./timestamp-shifter";
import { MongoSource } from "./mongo-source";

const DAY_MS = 24 * 60 * 60 * 1000;
const AVAILABILITY_SAMPLE = 20;
/** Diferencia aceptada en proporciones (uptime), por redondeo de coma flotante. */
const EPSILON = 1e-9;
/** Fallos que se detallan por chequeo; el resto solo se cuenta. */
const MAX_DETAILS = 20;

export interface CheckResult {
  name: string;
  ok: boolean;
  /** Qué se comprobó o por qué se omitió. */
  note?: string;
  failures?: string[];
}

export interface HeartbeatStats {
  count: number;
  minTs: number | null;
  maxTs: number | null;
  sumStatus: number;
  sumPing: number;
}

export interface MonitorBeatStats extends HeartbeatStats {
  /** Beats que cuentan para el uptime de 24 h y su suma ponderada (mismo criterio que getSummaries). */
  total24h: number;
  ups24h: number;
  last: { ts: number; status: number; ping: number | null; msg: string | null } | null;
}

export interface VerifyInput {
  db: SqliteDb;
  source: MongoSource;
  now: number;
  tables: Record<string, TableReport>;
  samples: SampledRow[];
  beatStats: Map<string, MonitorBeatStats>;
  fedBeatStats: Map<string, HeartbeatStats>;
  monitorIds: Map<string, unknown>;
  encryptionKey: string | null;
  random: () => number;
}

class Check {
  private readonly failures: string[] = [];
  private failed = 0;

  constructor(
    readonly name: string,
    private readonly note?: string,
  ) {}

  fail(detail: string): void {
    this.failed++;
    if (this.failures.length < MAX_DETAILS) this.failures.push(detail);
  }

  result(): CheckResult {
    const failures = this.failed > this.failures.length ? [...this.failures, `… y ${this.failed - this.failures.length} más`] : this.failures;
    return { name: this.name, ok: this.failed === 0, ...(this.note ? { note: this.note } : {}), ...(failures.length ? { failures } : {}) };
  }
}

/** Verificación posterior a la copia (spec 10 §5.3). Cualquier chequeo fallido aborta la migración. */
export async function verifyMigration(input: VerifyInput): Promise<CheckResult[]> {
  return [
    checkCounts(input),
    checkHeartbeatAggregates(input),
    checkFederatedHeartbeatAggregates(input),
    await checkUptime(input),
    await checkAvailability(input),
    checkSamples(input),
    checkSecrets(input),
    checkIntegrity(input.db),
  ];
}

function checkCounts({ db, tables }: VerifyInput): CheckResult {
  const check = new Check("conteos", "origen − omitidos = copiados = filas en SQLite, por tabla");
  for (const [table, report] of Object.entries(tables)) {
    const skipped = Object.values(report.skipped).reduce((a, b) => a + b, 0);
    const inSqlite = db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)!.n;
    if (report.source - skipped !== report.copied) {
      check.fail(`${table}: origen ${report.source} − omitidos ${skipped} ≠ copiados ${report.copied}`);
    }
    if (inSqlite !== report.copied) check.fail(`${table}: copiados ${report.copied} ≠ filas en SQLite ${inSqlite}`);
  }
  return check.result();
}

interface AggregateRow {
  ref_id: string;
  n: number;
  min_ts: number | null;
  max_ts: number | null;
  sum_status: number | null;
  sum_ping: number | null;
}

function aggregates(db: SqliteDb, table: string): Map<string, AggregateRow> {
  const rows = db.all<AggregateRow>(
    `SELECT s.ref_id, COUNT(h.ts) AS n, MIN(h.ts) AS min_ts, MAX(h.ts) AS max_ts,
            TOTAL(h.status) AS sum_status, TOTAL(h.ping) AS sum_ping
     FROM series s LEFT JOIN ${table} h ON h.series_key = s.key
     GROUP BY s.key`,
  );
  return new Map(rows.map((r) => [r.ref_id, r]));
}

function compareAggregates(check: Check, expected: Map<string, HeartbeatStats>, actual: Map<string, AggregateRow>): void {
  for (const [refId, stats] of expected) {
    const row = actual.get(refId);
    if (!row) {
      check.fail(`${refId}: sin serie en SQLite`);
      continue;
    }
    const pairs: [string, number | null, number | null][] = [
      ["cantidad", stats.count, row.n],
      ["primer ts", stats.minTs, row.min_ts],
      ["último ts", stats.maxTs, row.max_ts],
      ["suma de estados", stats.sumStatus, row.sum_status ?? 0],
      ["suma de latencias", stats.sumPing, row.sum_ping ?? 0],
    ];
    for (const [label, want, got] of pairs) {
      if (want !== got) check.fail(`${refId}: ${label} ${String(want)} en origen, ${String(got)} en SQLite`);
    }
  }
}

function checkHeartbeatAggregates({ db, beatStats }: VerifyInput): CheckResult {
  const check = new Check("heartbeats por monitor", "cantidad, primer y último instante, suma de estados y de latencias");
  compareAggregates(check, beatStats, aggregates(db, "heartbeats"));
  return check.result();
}

function checkFederatedHeartbeatAggregates({ db, fedBeatStats }: VerifyInput): CheckResult {
  const check = new Check("heartbeats federados por vínculo", "cantidad, primer y último instante, suma de estados y de latencias");
  compareAggregates(check, fedBeatStats, aggregates(db, "federated_heartbeats"));
  return check.result();
}

/** El uptime de 24 h y el último estado que mostrará el dashboard, calculado por el repositorio real. */
async function checkUptime({ db, now, beatStats }: VerifyInput): Promise<CheckResult> {
  const check = new Check("uptime 24 h y último estado", "SqliteHeartbeatRepository.getSummaries frente a lo leído de Mongo");
  const ids = [...beatStats.keys()];
  const summaries = ids.length ? await new SqliteHeartbeatRepository(db, () => now).getSummaries(ids) : {};
  for (const [id, stats] of beatStats) {
    const summary = summaries[id];
    if (!stats.last) {
      if (summary.lastCheckedAt) check.fail(`${id}: sin heartbeats en origen pero SQLite tiene uno`);
      continue;
    }
    const expectedUptime = stats.total24h === 0 ? 1 : stats.ups24h / stats.total24h;
    if (summary.uptime24h === null || Math.abs(summary.uptime24h - expectedUptime) > EPSILON) {
      check.fail(`${id}: uptime ${expectedUptime} en origen, ${String(summary.uptime24h)} en SQLite`);
    }
    if (summary.lastCheckedAt?.getTime() !== stats.last.ts || summary.lastStatus !== stats.last.status || summary.lastPing !== stats.last.ping) {
      check.fail(`${id}: el último heartbeat no coincide`);
    }
  }
  return check.result();
}

/**
 * Disponibilidad de 30 días de una muestra de monitores: se vuelve a leer Mongo (aplicando el
 * mismo corrimiento de 1 ms) y se compara con el cálculo del repositorio sobre SQLite.
 */
async function checkAvailability({ db, source, now, monitorIds, random }: VerifyInput): Promise<CheckResult> {
  const sample = pickSample([...monitorIds.entries()], AVAILABILITY_SAMPLE, random);
  const check = new Check("disponibilidad 30 días", `${sample.length} monitores al azar: incidentes, caída y uptime`);
  if (sample.length === 0) return check.result();
  const from = new Date(now - HEARTBEAT_RETENTION_DAYS * DAY_MS);
  const to = new Date(now);
  const report = await new SqliteHeartbeatRepository(db, () => now).getAvailabilityReport(sample.map(([id]) => id), from, to);

  for (const [id, rawId] of sample) {
    const shifter = new TimestampShifter();
    const beats: { timestamp: Date; status: MonitorStatus }[] = [];
    for await (const doc of source.find("heartbeats", { monitorId: rawId, timestamp: { $gte: from } }, { sortBy: "timestamp" })) {
      const original = ms(doc.timestamp);
      if (original === null || !isValidStatus(doc.status)) continue;
      const ts = shifter.next(original);
      if (ts < to.getTime() && doc.debug !== true) beats.push({ timestamp: new Date(ts), status: doc.status as MonitorStatus });
    }
    const expected = computeAvailabilityStats(beats, from, to);
    const actual = report[id];
    if (
      expected.incidents !== actual.incidents ||
      Math.abs(expected.downtimeSeconds - actual.downtimeSeconds) > EPSILON ||
      Math.abs(expected.uptimeRatio - actual.uptimeRatio) > EPSILON
    ) {
      check.fail(`${id}: ${JSON.stringify(expected)} en origen, ${JSON.stringify(actual)} en SQLite`);
    }
  }
  return check.result();
}

/** Muestra profunda: la fila guardada coincide columna por columna con la convertida. */
function checkSamples({ db, samples }: VerifyInput): CheckResult {
  const check = new Check("muestra campo a campo", `${samples.length} filas (1 % por tabla, mínimo 50)`);
  for (const { table, where, expected } of samples) {
    const keys = Object.keys(where);
    const stored = db.get<Record<string, SqlValue>>(
      `SELECT * FROM ${table} WHERE ${keys.map((k) => `${k} = ?`).join(" AND ")}`,
      keys.map((k) => where[k]),
    );
    const label = `${table} ${JSON.stringify(where)}`;
    if (!stored) {
      check.fail(`${label}: no está en SQLite`);
      continue;
    }
    for (const [column, value] of Object.entries(expected)) {
      if (value === undefined) continue; // la columna tomó su DEFAULT
      if (stored[column] !== value) check.fail(`${label}.${column}: ${JSON.stringify(value)} esperado, ${JSON.stringify(stored[column])} guardado`);
    }
  }
  return check.result();
}

/** Los secretos se copian tal cual: con la clave de la instalación tienen que poder abrirse. */
function checkSecrets({ db, encryptionKey }: VerifyInput): CheckResult {
  if (!encryptionKey) {
    return { name: "secretos", ok: true, note: "Omitido: sin AZKIN_TLS_ENCRYPTION_KEY ni AZKIN_JWT_SECRET no hay con qué descifrar." };
  }
  const check = new Check("secretos", "canales, SNMP, cabeceras, respaldos y secretos de federación se descifran con la clave actual");
  const { failed } = rewriteStoredSecrets(db, (value) => (FieldCipher.canDecrypt(value, encryptionKey) ? value : null), true);
  if (failed > 0) check.fail(`${failed} secretos de canales, monitores o respaldos no se descifran`);
  for (const row of db.all<{ id: string; remote_secret_encrypted: string }>("SELECT id, remote_secret_encrypted FROM federated_instances")) {
    try {
      decryptPrivateKey(row.remote_secret_encrypted, encryptionKey);
    } catch {
      check.fail(`federated_instances ${row.id}: el secreto del par no se descifra`);
    }
  }
  return check.result();
}

function checkIntegrity(db: SqliteDb): CheckResult {
  const check = new Check("integridad SQLite", "PRAGMA integrity_check y foreign_key_check");
  const integrity = db.all<{ integrity_check: string }>("PRAGMA integrity_check");
  if (integrity.length !== 1 || integrity[0].integrity_check !== "ok") {
    for (const row of integrity) check.fail(row.integrity_check);
  }
  for (const row of db.all<{ table: string; rowid: number; parent: string }>("PRAGMA foreign_key_check")) {
    check.fail(`${row.table} fila ${row.rowid} sin su ${row.parent}`);
  }
  return check.result();
}

function pickSample<T>(items: T[], size: number, random: () => number): T[] {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, size);
}
