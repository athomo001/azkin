// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  DEBUG_TRACE_MAX_PER_MONITOR,
  DebugTraceRange,
  IMonitorDebugTraceRepository,
  ListDebugTracesQuery,
} from "../../../../application/ports/repositories/monitor-debug-trace-repository";
import { IMonitorDebugTrace } from "../../../../domain/entities/monitor-debug-trace";
import { fromJson, fromMsRequired, toJson } from "../convert";
import { normalizeId } from "../ids";
import { SqliteDb } from "../sqlite-db";

/** Cada cuántas trazas guardadas de un monitor se revisa el tope por monitor (igual que en Mongo). */
const CAP_CHECK_EVERY = 200;
/** Filas por consulta al exportar en streaming. */
const STREAM_PAGE_SIZE = 500;

interface DebugTraceRow {
  id: number;
  monitor_id: string;
  ts: number;
  trigger: IMonitorDebugTrace["trigger"];
  duration_ms: number;
  context: string;
  result: string;
  network: string;
  decision: string;
  alert: string;
}

interface Where {
  sql: string;
  params: Record<string, string | number>;
}

export class SqliteMonitorDebugTraceRepository implements IMonitorDebugTraceRepository {
  private readonly savesSinceCapCheck = new Map<string, number>();

  constructor(
    private readonly db: SqliteDb,
    private readonly maxPerMonitor = DEBUG_TRACE_MAX_PER_MONITOR,
    private readonly capCheckEvery = CAP_CHECK_EVERY,
  ) {}

  async save(trace: IMonitorDebugTrace): Promise<void> {
    const monitorId = normalizeId(trace.monitorId);
    if (!monitorId) return;
    this.db.run(
      `INSERT INTO monitor_debug_traces (monitor_id, ts, "trigger", duration_ms, context, result, network, decision, alert)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        monitorId,
        trace.timestamp.getTime(),
        trace.trigger,
        Math.round(trace.durationMs),
        toJson(trace.context),
        toJson(trace.result),
        toJson(trace.network),
        toJson(trace.decision),
        toJson(trace.alert),
      ],
    );
    const saves = (this.savesSinceCapCheck.get(monitorId) ?? 0) + 1;
    if (saves >= this.capCheckEvery) {
      this.savesSinceCapCheck.set(monitorId, 0);
      this.enforceCap(monitorId);
    } else {
      this.savesSinceCapCheck.set(monitorId, saves);
    }
  }

  async list(monitorId: string, query: ListDebugTracesQuery): Promise<IMonitorDebugTrace[]> {
    const where = this.where(monitorScope(monitorId), query);
    if (!where) return [];
    if (query.before) {
      where.sql += " AND ts < :before";
      where.params.before = query.before.getTime();
    }
    return this.db
      .all<DebugTraceRow>(`SELECT * FROM monitor_debug_traces WHERE ${where.sql} ORDER BY ts DESC, id DESC LIMIT :limit`, {
        ...where.params,
        limit: query.limit,
      })
      .map(toDomain);
  }

  /**
   * Más antiguas primero, por páginas con cursor (ts, id): no deja una sentencia abierta entre
   * `yield` y `yield` (el consumidor es asíncrono y la conexión es compartida).
   */
  async *stream(monitorId: string, range: DebugTraceRange): AsyncIterable<IMonitorDebugTrace> {
    const where = this.where(monitorScope(monitorId), range);
    if (!where) return;
    let cursor = { ts: Number.MIN_SAFE_INTEGER, id: 0 };
    for (;;) {
      const page = this.db.all<DebugTraceRow>(
        `SELECT * FROM monitor_debug_traces WHERE ${where.sql} AND (ts, id) > (:afterTs, :afterId)
         ORDER BY ts, id LIMIT :limit`,
        { ...where.params, afterTs: cursor.ts, afterId: cursor.id, limit: STREAM_PAGE_SIZE },
      );
      for (const row of page) yield toDomain(row);
      if (page.length < STREAM_PAGE_SIZE) return;
      const last = page[page.length - 1];
      cursor = { ts: last.ts, id: last.id };
    }
  }

  async count(monitorId: string | null, range: DebugTraceRange = {}): Promise<number> {
    const where = this.where(monitorScope(monitorId), range);
    if (!where) return 0;
    return this.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM monitor_debug_traces WHERE ${where.sql}`, where.params)!.n;
  }

  async deleteRange(monitorId: string | null, range: DebugTraceRange = {}): Promise<number> {
    const where = this.where(monitorScope(monitorId), range);
    if (!where) return 0;
    return this.db.run(`DELETE FROM monitor_debug_traces WHERE ${where.sql}`, where.params).changes;
  }

  /** Si un monitor supera el tope, descarta sus trazas más viejas. */
  private enforceCap(monitorId: string): void {
    const total = this.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM monitor_debug_traces WHERE monitor_id = ?", [monitorId])!.n;
    const excess = total - this.maxPerMonitor;
    if (excess <= 0) return;
    this.db.run(
      `DELETE FROM monitor_debug_traces WHERE id IN (
         SELECT id FROM monitor_debug_traces WHERE monitor_id = ? ORDER BY ts, id LIMIT ?
       )`,
      [monitorId, excess],
    );
  }

  /**
   * Filtro por monitor y rango. `monitorId`: string = ese monitor, null = todos, undefined = ID
   * inválido (no hay nada que buscar → devuelve null).
   */
  private where(monitorId: string | null | undefined, range: DebugTraceRange): Where | null {
    if (monitorId === undefined) return null;
    const clauses = ["1 = 1"];
    const params: Record<string, string | number> = {};
    if (monitorId !== null) {
      clauses.push("monitor_id = :monitorId");
      params.monitorId = monitorId;
    }
    if (range.from) {
      clauses.push("ts >= :from");
      params.from = range.from.getTime();
    }
    if (range.to) {
      clauses.push("ts <= :to");
      params.to = range.to.getTime();
    }
    return { sql: clauses.join(" AND "), params };
  }
}

/** null = todas las trazas; undefined = ID inválido (no hay nada que buscar). */
function monitorScope(monitorId: string | null): string | null | undefined {
  return monitorId === null ? null : (normalizeId(monitorId) ?? undefined);
}

function toDomain(row: DebugTraceRow): IMonitorDebugTrace {
  return {
    id: String(row.id),
    monitorId: row.monitor_id,
    timestamp: fromMsRequired(row.ts),
    trigger: row.trigger,
    durationMs: row.duration_ms,
    context: fromJson<IMonitorDebugTrace["context"]>(row.context, {} as IMonitorDebugTrace["context"]),
    result: fromJson<IMonitorDebugTrace["result"]>(row.result, {} as IMonitorDebugTrace["result"]),
    network: fromJson<IMonitorDebugTrace["network"]>(row.network, {} as IMonitorDebugTrace["network"]),
    decision: fromJson<IMonitorDebugTrace["decision"]>(row.decision, {} as IMonitorDebugTrace["decision"]),
    alert: fromJson<IMonitorDebugTrace["alert"]>(row.alert, {} as IMonitorDebugTrace["alert"]),
  };
}
