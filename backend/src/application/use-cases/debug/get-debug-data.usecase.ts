// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IMonitorRepository } from "../../ports/repositories/monitor-repository";
import { DebugTraceRange, IMonitorDebugTraceRepository } from "../../ports/repositories/monitor-debug-trace-repository";
import { analyzeTraces, DebugSummary } from "../../services/debug-analysis";
import { isDebugActive } from "../../services/debug-mode";
import { IMonitorDebugTrace } from "../../../domain/entities/monitor-debug-trace";
import { IMonitor } from "../../../domain/entities/monitor";
import { NotFoundError } from "../../../domain/errors/domain-error";

export interface DebugMonitorOverview {
  id: string;
  name: string;
  type: string;
  group: string | null;
  debugMode: boolean;
  debugActive: boolean;
  debugUntil: string | null;
  debugStartedBy: string | null;
  traceCount: number;
  checks: number;
  failureRate: number;
  transitions: number;
  topError: string | null;
  latency: DebugSummary["latency"];
  lastTraceAt: string | null;
}

/**
 * QA-036: lecturas del apartado "Monitores en debug": la lista con estadísticas, las trazas de un
 * monitor (paginadas) y el análisis completo (estadísticas, serie, resumen y recomendaciones).
 */
export class GetDebugDataUseCase {
  constructor(
    private readonly monitors: IMonitorRepository,
    private readonly traces: IMonitorDebugTraceRepository,
  ) {}

  /** Monitores en debug, más los que ya salieron de debug pero conservan trazas. */
  async overview(): Promise<{ monitors: DebugMonitorOverview[]; totalTraces: number; withoutAlerts: number }> {
    const all = await this.monitors.findAll();
    const rows: DebugMonitorOverview[] = [];
    for (const monitor of all) {
      const traceCount = await this.traces.count(monitor.id);
      if (!monitor.debugMode && traceCount === 0) continue;
      // Estadísticas de las últimas 24 h: rápidas aun con 100.000 trazas guardadas.
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const summary = await analyzeTraces(this.traces.stream(monitor.id, { from: since }));
      rows.push({
        id: monitor.id,
        name: monitor.name,
        type: monitor.type,
        group: monitor.group ?? null,
        debugMode: monitor.debugMode === true,
        debugActive: isDebugActive(monitor),
        debugUntil: monitor.debugUntil ? new Date(monitor.debugUntil).toISOString() : null,
        debugStartedBy: monitor.debugStartedBy ?? null,
        traceCount,
        checks: summary.total,
        failureRate: summary.failureRate,
        transitions: summary.transitions,
        topError: summary.topError,
        latency: summary.latency,
        lastTraceAt: summary.to,
      });
    }
    rows.sort((a, b) => Number(b.debugActive) - Number(a.debugActive) || a.name.localeCompare(b.name));
    return {
      monitors: rows,
      totalTraces: await this.traces.count(null),
      withoutAlerts: rows.filter((r) => r.debugActive).length,
    };
  }

  async listTraces(monitorId: string, query: DebugTraceRange & { limit?: number; before?: Date }): Promise<IMonitorDebugTrace[]> {
    await this.requireMonitor(monitorId);
    return this.traces.list(monitorId, { ...query, limit: Math.min(Math.max(query.limit ?? 200, 1), 1000) });
  }

  async summary(monitorId: string, range: DebugTraceRange): Promise<{ monitor: IMonitor; summary: DebugSummary }> {
    const monitor = await this.requireMonitor(monitorId);
    const summary = await analyzeTraces(this.traces.stream(monitorId, range), {
      ignoreTls: monitor.ignoreTls,
      retries: monitor.retries,
      interval: monitor.interval,
      retryInterval: monitor.retryInterval,
      type: monitor.type,
    });
    return { monitor, summary };
  }

  async requireMonitor(monitorId: string): Promise<IMonitor> {
    const monitor = await this.monitors.findById(monitorId);
    if (!monitor) throw new NotFoundError("Monitor no encontrado");
    return monitor;
  }
}
