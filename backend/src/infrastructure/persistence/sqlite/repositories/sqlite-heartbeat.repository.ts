// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  HeartbeatSummary,
  IHeartbeatRepository,
  RecentEventRecord,
} from "../../../../application/ports/repositories/heartbeat-repository";
import {
  AvailabilityStats,
  computeAvailabilityStats,
} from "../../../../application/services/availability-report-calculator";
import { IHeartbeat } from "../../../../domain/entities/heartbeat";
import { MonitorStatus } from "../../../../domain/value-objects/monitor-status";
import { fromBool, fromMs, fromMsRequired, toBool, toJson, toMs } from "../convert";
import { normalizeId } from "../ids";
import { SqliteDb } from "../sqlite-db";
import { seriesKeyFor } from "./series";

const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * La clave primaria es (serie, ts): dos heartbeats del mismo monitor en el mismo milisegundo
 * (un "Probar ahora" justo con el chequeo programado) chocarían. El segundo se corre 1 ms.
 */
const MAX_TS_COLLISION_RETRIES = 100;

interface HeartbeatRow {
  ref_id: string;
  ts: number;
  status: number;
  ping: number | null;
  msg: string | null;
  cert_expiry: number | null;
  cert_expiry_at: number | null;
  domain_expiry: number | null;
  edge_protection: string | null;
  is_local_network_down: number;
  debug: number;
  error_code: string | null;
}

interface SummaryRow {
  ref_id: string;
  ts: number | null;
  status: number | null;
  ping: number | null;
  msg: string | null;
  cert_expiry: number | null;
  cert_expiry_at: number | null;
  domain_expiry: number | null;
  edge_protection: string | null;
  is_local_network_down: number | null;
  total: number | null;
  ups: number | null;
}

/** Columnas de heartbeats más el ID del monitor (series.ref_id). */
const HEARTBEAT_COLUMNS = `s.ref_id, h.ts, h.status, h.ping, h.msg, h.cert_expiry, h.cert_expiry_at, h.domain_expiry,
  h.edge_protection, h.is_local_network_down, h.debug, h.error_code`;

/** Series de los monitores pedidos (parámetro `:ids`, arreglo JSON de IDs normalizados). */
const REQUESTED_SERIES = "series s JOIN (SELECT DISTINCT value AS ref_id FROM json_each(:ids)) r ON r.ref_id = s.ref_id";

export class SqliteHeartbeatRepository implements IHeartbeatRepository {
  constructor(
    private readonly db: SqliteDb,
    private readonly now: () => number = Date.now,
  ) {}

  async save(beat: IHeartbeat): Promise<void> {
    const monitorId = normalizeId(beat.monitorId);
    if (!monitorId) throw new Error(`monitorId no es un ID válido: ${String(beat.monitorId)}`);
    this.db.transaction(() => {
      const seriesKey = seriesKeyFor(this.db, "monitor", monitorId);
      const base = beat.timestamp.getTime();
      for (let shift = 0; shift <= MAX_TS_COLLISION_RETRIES; shift++) {
        const { changes } = this.db.run(
          `INSERT INTO heartbeats (series_key, ts, status, ping, msg, cert_expiry, cert_expiry_at, domain_expiry, edge_protection, is_local_network_down, debug, error_code)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (series_key, ts) DO NOTHING`,
          [
            seriesKey,
            base + shift,
            beat.status,
            roundOrNull(beat.ping),
            beat.msg,
            roundOrNull(beat.certExpiry),
            toMs(beat.certExpiryAt),
            roundOrNull(beat.domainExpiry),
            beat.edgeProtection ?? null,
            toBool(beat.isLocalNetworkDown ?? false),
            toBool(beat.debug ?? false),
            beat.errorCode ?? null,
          ],
        );
        if (changes > 0) return;
      }
      throw new Error(`No se pudo guardar el heartbeat de ${monitorId}: ${MAX_TS_COLLISION_RETRIES} colisiones de timestamp seguidas`);
    });
  }

  async findLast24h(monitorId: string): Promise<IHeartbeat[]> {
    return this.findHistory(monitorId, DAY_MS);
  }

  async findHistory(monitorId: string, durationMs: number): Promise<IHeartbeat[]> {
    const id = normalizeId(monitorId);
    if (!id) return [];
    return this.db
      .all<HeartbeatRow>(
        `SELECT ${HEARTBEAT_COLUMNS} FROM series s JOIN heartbeats h ON h.series_key = s.key
         WHERE s.ref_id = ? AND h.ts >= ? ORDER BY h.ts`,
        [id, this.now() - Math.max(0, durationMs)],
      )
      .map(toHeartbeat);
  }

  async findSince(monitorId: string, since: Date | null, limit?: number): Promise<IHeartbeat[]> {
    const id = normalizeId(monitorId);
    if (!id) return [];
    return this.db
      .all<HeartbeatRow>(
        `SELECT ${HEARTBEAT_COLUMNS} FROM series s JOIN heartbeats h ON h.series_key = s.key
         WHERE s.ref_id = ? AND h.ts > ? ORDER BY h.ts LIMIT ?`,
        [id, since ? since.getTime() : Number.MIN_SAFE_INTEGER, limit && limit > 0 ? limit : -1],
      )
      .map(toHeartbeat);
  }

  async findHistoryForMonitors(monitorIds: string[], durationMs: number): Promise<IHeartbeat[]> {
    const ids = validIds(monitorIds);
    if (ids.length === 0) return [];
    return this.db
      .all<HeartbeatRow>(
        `SELECT ${HEARTBEAT_COLUMNS} FROM ${REQUESTED_SERIES} JOIN heartbeats h ON h.series_key = s.key
         WHERE h.ts >= :since ORDER BY h.ts DESC`,
        { ids: toJson(ids), since: this.now() - Math.max(0, durationMs) },
      )
      .map(toHeartbeat);
  }

  async deleteByMonitor(monitorId: string): Promise<void> {
    const id = normalizeId(monitorId);
    if (!id) return;
    this.db.transaction(() => {
      this.db.run("DELETE FROM heartbeats WHERE series_key = (SELECT key FROM series WHERE ref_id = ? AND kind = 'monitor')", [id]);
      this.db.run("DELETE FROM series WHERE ref_id = ? AND kind = 'monitor'", [id]);
    });
  }

  /**
   * Una sola consulta para todos los monitores: el último heartbeat (por la clave primaria
   * (serie, ts), sin recorrer el historial) y el uptime de las últimas 24 h.
   *
   * Uptime: MAINTENANCE y PENDING quedan fuera (ni suman ni restan), DEGRADED cuenta medio y
   * los beats en modo debug no cuentan — mismo criterio que la implementación Mongo.
   */
  async getSummaries(monitorIds: string[]): Promise<Record<string, HeartbeatSummary>> {
    const requested = new Map<string, string>();
    for (const original of monitorIds) {
      const id = normalizeId(original);
      if (id) requested.set(original, id);
    }
    const rows = new Map<string, SummaryRow>();
    if (requested.size > 0) {
      const found = this.db.all<SummaryRow>(
        `SELECT s.ref_id, h.ts, h.status, h.ping, h.msg, h.cert_expiry, h.cert_expiry_at, h.domain_expiry, h.edge_protection, h.is_local_network_down,
                agg.total, agg.ups
         FROM ${REQUESTED_SERIES}
         LEFT JOIN heartbeats h
           ON h.series_key = s.key AND h.ts = (SELECT MAX(ts) FROM heartbeats WHERE series_key = s.key)
         LEFT JOIN (
           SELECT series_key,
                  COUNT(*) AS total,
                  SUM(CASE status WHEN ${MonitorStatus.UP} THEN 1.0 WHEN ${MonitorStatus.DEGRADED} THEN 0.5 ELSE 0 END) AS ups
           FROM heartbeats
           WHERE ts >= :since AND debug = 0 AND status NOT IN (${MonitorStatus.MAINTENANCE}, ${MonitorStatus.PENDING})
             AND series_key IN (SELECT s2.key FROM series s2 JOIN json_each(:ids) j ON j.value = s2.ref_id)
           GROUP BY series_key
         ) agg ON agg.series_key = s.key`,
        { ids: toJson([...new Set(requested.values())]), since: this.now() - DAY_MS },
      );
      for (const row of found) rows.set(row.ref_id, row);
    }

    const result: Record<string, HeartbeatSummary> = {};
    for (const [original, id] of requested) {
      const row = rows.get(id);
      result[original] = row && row.ts !== null ? toSummary(row) : emptySummary();
    }
    return result;
  }

  async findLastEventsForMonitors(monitorIds: string[], limit: number): Promise<RecentEventRecord[]> {
    const ids = validIds(monitorIds);
    if (ids.length === 0) return [];
    return this.db
      .all<HeartbeatRow>(
        `SELECT ${HEARTBEAT_COLUMNS} FROM ${REQUESTED_SERIES} JOIN heartbeats h ON h.series_key = s.key
         ORDER BY h.ts DESC LIMIT :limit`,
        { ids: toJson(ids), limit },
      )
      .map((row) => ({
        monitorId: row.ref_id,
        timestamp: fromMsRequired(row.ts),
        status: row.status,
        ping: row.ping,
        msg: row.msg,
        errorCode: row.error_code,
        debug: fromBool(row.debug),
      }));
  }

  /** Todos los monitores en una sola consulta; el cálculo por monitor sigue en el servicio de aplicación. */
  async getAvailabilityReport(
    monitorIds: string[],
    from: Date,
    to: Date,
    maxIntervalSeconds?: number,
  ): Promise<Record<string, AvailabilityStats>> {
    const requested = new Map<string, string>();
    for (const original of monitorIds) {
      const id = normalizeId(original);
      if (id) requested.set(original, id);
    }
    const beatsById = new Map<string, { timestamp: Date; status: MonitorStatus }[]>();
    if (requested.size > 0) {
      const rows = this.db.all<{ ref_id: string; ts: number; status: number }>(
        `SELECT s.ref_id, h.ts, h.status FROM ${REQUESTED_SERIES} JOIN heartbeats h ON h.series_key = s.key
         WHERE h.ts >= :from AND h.ts < :to AND h.debug = 0
         ORDER BY s.ref_id, h.ts`,
        { ids: toJson([...new Set(requested.values())]), from: from.getTime(), to: to.getTime() },
      );
      for (const row of rows) {
        const list = beatsById.get(row.ref_id) ?? [];
        list.push({ timestamp: fromMsRequired(row.ts), status: row.status as MonitorStatus });
        beatsById.set(row.ref_id, list);
      }
    }

    const result: Record<string, AvailabilityStats> = {};
    for (const [original, id] of requested) {
      result[original] = computeAvailabilityStats(beatsById.get(id) ?? [], from, to, maxIntervalSeconds);
    }
    return result;
  }
}

function validIds(ids: string[]): string[] {
  return [...new Set(ids.map(normalizeId).filter((id): id is string => id !== null))];
}

function roundOrNull(value: number | null | undefined): number | null {
  return value === null || value === undefined || !Number.isFinite(value) ? null : Math.round(value);
}

function toHeartbeat(row: HeartbeatRow): IHeartbeat {
  return {
    monitorId: row.ref_id,
    timestamp: fromMsRequired(row.ts),
    status: row.status as MonitorStatus,
    ping: row.ping,
    msg: row.msg,
    certExpiry: row.cert_expiry,
    certExpiryAt: fromMs(row.cert_expiry_at),
    domainExpiry: row.domain_expiry,
    edgeProtection: row.edge_protection ?? null,
    isLocalNetworkDown: fromBool(row.is_local_network_down),
    debug: fromBool(row.debug),
    errorCode: row.error_code,
  };
}

function toSummary(row: SummaryRow): HeartbeatSummary {
  const total = row.total ?? 0;
  const isUp = row.status === MonitorStatus.UP;
  return {
    lastStatus: row.status as MonitorStatus,
    lastPing: row.ping,
    uptime24h: total === 0 ? 1.0 : (row.ups ?? 0) / total,
    lastErrorMsg: isUp ? null : row.msg,
    lastCheckedAt: fromMs(row.ts),
    certExpiry: row.cert_expiry,
    certExpiryAt: fromMs(row.cert_expiry_at),
    domainExpiry: row.domain_expiry,
    edgeProtection: row.edge_protection ?? null,
    isLocalNetworkDown: fromBool(row.is_local_network_down ?? 0),
  };
}

function emptySummary(): HeartbeatSummary {
  return {
    lastStatus: MonitorStatus.PENDING,
    lastPing: null,
    uptime24h: null,
    lastErrorMsg: null,
    lastCheckedAt: null,
    certExpiry: null,
    certExpiryAt: null,
    domainExpiry: null,
    edgeProtection: null,
    isLocalNetworkDown: false,
  };
}
