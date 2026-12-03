// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Request, Response } from "express";
import { SetMonitorDebugUseCase } from "../../../application/use-cases/debug/set-monitor-debug.usecase";
import { DeleteDebugTracesUseCase } from "../../../application/use-cases/debug/delete-debug-traces.usecase";
import { CheckNowUseCase } from "../../../application/use-cases/debug/check-now.usecase";
import { GetDebugDataUseCase } from "../../../application/use-cases/debug/get-debug-data.usecase";
import { UpdateMonitorUseCase } from "../../../application/use-cases/monitors/update-monitor.usecase";
import { IMonitorDebugTraceRepository, DebugTraceRange } from "../../../application/ports/repositories/monitor-debug-trace-repository";
import { IAuditLogRepository } from "../../../application/ports/repositories/audit-log-repository";
import { IUserRepository } from "../../../application/ports/repositories/user-repository";
import { isDebugDuration } from "../../../application/services/debug-mode";
import { DebugAnalyzer } from "../../../application/services/debug-analysis";
import {
  csvHeader,
  DEBUG_EXPORT_NOTE,
  DebugExportFormat,
  DebugExportMeta,
  ESTIMATED_TRACE_BYTES,
  isDebugExportFormat,
  LARGE_EXPORT_THRESHOLD,
  safeFileName,
  toCsvRow,
  toExportTrace,
} from "../../../application/services/debug-export";
import { IMonitor } from "../../../domain/entities/monitor";
import { ValidationError } from "../../../domain/errors/domain-error";
import { ZipStreamWriter } from "../../export/zip-stream-writer";

function parseDate(value: unknown, field: string): Date | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) throw new ValidationError(`Fecha inválida en "${field}"`);
  return d;
}

function parseRange(source: Record<string, unknown>): DebugTraceRange {
  const range = { from: parseDate(source.from, "from"), to: parseDate(source.to, "to") };
  if (range.from && range.to && range.from > range.to) throw new ValidationError("El rango de fechas es inválido (desde > hasta)");
  return range;
}

/**
 * QA-035/036: API del modo debug y de "Probar ahora", montada en `/api/v1/debug` (solo Admin).
 * Las exportaciones se generan en streaming: nunca cargan todas las trazas en memoria.
 */
export class DebugController {
  constructor(
    private readonly setDebug: SetMonitorDebugUseCase,
    private readonly deleteTraces: DeleteDebugTracesUseCase,
    private readonly checkNow: CheckNowUseCase,
    private readonly data: GetDebugDataUseCase,
    private readonly updateMonitor: UpdateMonitorUseCase,
    private readonly traces: IMonitorDebugTraceRepository,
    private readonly auditLog: IAuditLogRepository,
    private readonly users: IUserRepository,
    private readonly appVersion: string,
  ) {}

  overview = async (_req: Request, res: Response): Promise<void> => {
    res.json(await this.data.overview());
  };

  setMonitorDebug = async (req: Request, res: Response): Promise<void> => {
    const { enabled, duration, deleteTraces } = req.body ?? {};
    if (typeof enabled !== "boolean") throw new ValidationError('"enabled" debe ser true o false');
    if (duration !== undefined && !isDebugDuration(duration)) throw new ValidationError('"duration" debe ser 1h, 36h, 7d o unlimited');
    const [monitor] = await this.setDebug.execute({
      actorId: req.userId!,
      monitorIds: [String(req.params.id)],
      enabled,
      duration,
      deleteTraces: deleteTraces === true,
    });
    res.json(this.toDebugState(monitor));
  };

  bulkSetDebug = async (req: Request, res: Response): Promise<void> => {
    const { enabled, duration, monitorIds, group } = req.body ?? {};
    if (typeof enabled !== "boolean") throw new ValidationError('"enabled" debe ser true o false');
    if (duration !== undefined && !isDebugDuration(duration)) throw new ValidationError('"duration" debe ser 1h, 36h, 7d o unlimited');
    const updated = await this.setDebug.execute({
      actorId: req.userId!,
      monitorIds: Array.isArray(monitorIds) ? monitorIds.map(String) : undefined,
      group: typeof group === "string" && group ? group : undefined,
      enabled,
      duration,
    });
    res.json({ updated: updated.length, monitors: updated.map((m) => this.toDebugState(m)) });
  };

  runCheckNow = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.checkNow.execute(String(req.params.id)));
  };

  listTraces = async (req: Request, res: Response): Promise<void> => {
    const q = req.query as Record<string, unknown>;
    const traces = await this.data.listTraces(String(req.params.id), {
      ...parseRange(q),
      before: parseDate(q.before, "before"),
      limit: q.limit ? Number(q.limit) : undefined,
    });
    res.json(traces);
  };

  summary = async (req: Request, res: Response): Promise<void> => {
    const { summary } = await this.data.summary(String(req.params.id), parseRange(req.query as Record<string, unknown>));
    res.json(summary);
  };

  /** Cantidad de trazas y tamaño estimado, para el modal de borrado y el aviso de exportación grande. */
  countTraces = async (req: Request, res: Response): Promise<void> => {
    const q = req.query as Record<string, unknown>;
    const range = parseRange(q);
    const ids = typeof q.monitorIds === "string" && q.monitorIds ? q.monitorIds.split(",") : null;
    let count = 0;
    if (ids) for (const id of ids) count += await this.traces.count(id, range);
    else count = await this.traces.count(null, range);
    const includeBody = q.includeBody === "true";
    res.json({
      count,
      estimatedBytes: count * (includeBody ? ESTIMATED_TRACE_BYTES.withBody : ESTIMATED_TRACE_BYTES.withoutBody),
      large: count > LARGE_EXPORT_THRESHOLD,
    });
  };

  deleteMonitorTraces = async (req: Request, res: Response): Promise<void> => {
    const deleted = await this.deleteTraces.execute(req.userId!, String(req.params.id), parseRange(req.query as Record<string, unknown>));
    res.json({ deleted });
  };

  deleteAllTraces = async (req: Request, res: Response): Promise<void> => {
    const deleted = await this.deleteTraces.execute(req.userId!, null, parseRange(req.query as Record<string, unknown>));
    res.json({ deleted });
  };

  /** "Aplicar recomendaciones" al salir del modo debug: solo las que el Admin confirmó. */
  applyRecommendations = async (req: Request, res: Response): Promise<void> => {
    const keys: unknown = req.body?.keys;
    if (!Array.isArray(keys) || keys.length === 0) throw new ValidationError("Indica qué recomendaciones aplicar");
    const { summary } = await this.data.summary(String(req.params.id), {});
    const chosen = summary.recommendations.filter((r) => keys.includes(r.key));
    if (chosen.length === 0) throw new ValidationError("Ninguna de las recomendaciones indicadas aplica a este monitor");
    const patch = Object.assign({}, ...chosen.map((r) => r.patch));
    const updated = await this.updateMonitor.execute(req.userId!, String(req.params.id), patch);
    res.json({ applied: chosen.map((r) => r.key), monitor: this.toDebugState(updated) });
  };

  exportMonitor = async (req: Request, res: Response): Promise<void> => {
    const q = req.query as Record<string, unknown>;
    const format = (q.format ?? "json") as string;
    if (!isDebugExportFormat(format)) throw new ValidationError("Formato inválido: json, ndjson o csv");
    const range = parseRange(q);
    const includeBody = q.includeBody === "true";
    const monitor = await this.data.requireMonitor(String(req.params.id));
    const meta = await this.buildMeta(req, [monitor], range, includeBody);

    const ext = format === "csv" ? "csv" : format === "ndjson" ? "ndjson" : "json";
    res.setHeader("Content-Type", format === "csv" ? "text/csv; charset=utf-8" : format === "ndjson" ? "application/x-ndjson" : "application/json");
    res.setHeader("Content-Disposition", `attachment; filename="azkin-debug-${safeFileName(monitor.name)}.${ext}"`);

    let count = 0;
    for await (const chunk of this.renderMonitor(monitor, range, format, includeBody, meta, (n) => (count = n))) {
      if (!res.write(chunk)) await new Promise((resolve) => res.once("drain", resolve));
    }
    res.end();
    await this.auditExport(req.userId!, [monitor], range, format, count);
  };

  /** Varios monitores (o todos los que tienen trazas) en un ZIP: un archivo por monitor + resumen.json. */
  exportMany = async (req: Request, res: Response): Promise<void> => {
    const body = req.body ?? {};
    const format = (body.format ?? "json") as string;
    if (!isDebugExportFormat(format)) throw new ValidationError("Formato inválido: json, ndjson o csv");
    const range = parseRange(body);
    const includeBody = body.includeBody === true;
    let monitors: IMonitor[];
    if (body.monitorIds === "all") {
      const { monitors: withTraces } = await this.data.overview();
      monitors = await Promise.all(withTraces.map((m) => this.data.requireMonitor(m.id)));
    } else if (Array.isArray(body.monitorIds) && body.monitorIds.length > 0) {
      monitors = await Promise.all(body.monitorIds.map((id: unknown) => this.data.requireMonitor(String(id))));
    } else {
      throw new ValidationError('Indica "monitorIds" (lista) o "all"');
    }
    if (monitors.length === 0) throw new ValidationError("No hay monitores con trazas para exportar");

    const meta = await this.buildMeta(req, monitors, range, includeBody);
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="azkin-debug-${new Date().toISOString().slice(0, 10)}.zip"`);
    const zip = new ZipStreamWriter(res);
    const counts: Record<string, number> = {};
    const ext = format === "csv" ? "csv" : format === "ndjson" ? "ndjson" : "json";
    for (const monitor of monitors) {
      await zip.addFile(
        `${safeFileName(monitor.name)}-${monitor.id}.${ext}`,
        this.renderMonitor(monitor, range, format, includeBody, { ...meta, monitors: [{ id: monitor.id, name: monitor.name }] }, (n) => (counts[monitor.id] = n)),
      );
    }
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    await zip.addFile("resumen.json", [
      JSON.stringify({ ...meta, traceCount: total, perMonitor: monitors.map((m) => ({ id: m.id, name: m.name, traces: counts[m.id] ?? 0 })) }, null, 2),
    ]);
    await zip.finish();
    res.end();
    await this.auditExport(req.userId!, monitors, range, `zip/${format}`, total);
  };

  private async *renderMonitor(
    monitor: IMonitor,
    range: DebugTraceRange,
    format: DebugExportFormat,
    includeBody: boolean,
    meta: DebugExportMeta,
    onCount: (n: number) => void,
  ): AsyncGenerator<string> {
    const analyzer = new DebugAnalyzer();
    let count = 0;
    if (format === "csv") yield csvHeader(meta);
    if (format === "ndjson") yield JSON.stringify({ type: "meta", ...meta, monitor: this.monitorConfig(monitor) }) + "\n";
    if (format === "json") yield `{"meta":${JSON.stringify(meta)},"monitor":${JSON.stringify(this.monitorConfig(monitor))},"traces":[`;

    for await (const trace of this.traces.stream(monitor.id, range)) {
      analyzer.add(trace);
      if (format === "csv") yield toCsvRow(trace) + "\n";
      else if (format === "ndjson") yield JSON.stringify({ type: "trace", ...toExportTrace(trace, includeBody) }) + "\n";
      else yield (count > 0 ? "," : "") + JSON.stringify(toExportTrace(trace, includeBody));
      count++;
    }
    const summary = analyzer.finish({ ignoreTls: monitor.ignoreTls, retries: monitor.retries, interval: monitor.interval, retryInterval: monitor.retryInterval, type: monitor.type });
    const { series: _series, ...compactSummary } = summary;
    if (format === "ndjson") yield JSON.stringify({ type: "summary", traceCount: count, ...compactSummary }) + "\n";
    if (format === "json") yield `],"traceCount":${count},"summary":${JSON.stringify(compactSummary)}}`;
    onCount(count);
  }

  private monitorConfig(m: IMonitor): Record<string, unknown> {
    return {
      id: m.id,
      name: m.name,
      type: m.type,
      group: m.group ?? null,
      interval: m.interval,
      retries: m.retries,
      retryInterval: m.retryInterval,
      ignoreTls: m.ignoreTls === true,
      sameHostAsAzkin: m.sameHostAsAzkin === true,
      debugMode: m.debugMode === true,
      debugUntil: m.debugUntil ?? null,
    };
  }

  private async buildMeta(req: Request, monitors: IMonitor[], range: DebugTraceRange, includeBody: boolean): Promise<DebugExportMeta> {
    const user = await this.users.findById(req.userId!);
    let traceCount = 0;
    for (const m of monitors) traceCount += await this.traces.count(m.id, range);
    return {
      exportedAt: new Date().toISOString(),
      azkinVersion: this.appVersion,
      exportedBy: user?.email ?? user?.username ?? req.userId!,
      from: range.from?.toISOString() ?? null,
      to: range.to?.toISOString() ?? null,
      monitors: monitors.map((m) => ({ id: m.id, name: m.name })),
      traceCount,
      includeBody,
      note: DEBUG_EXPORT_NOTE,
    };
  }

  private async auditExport(actorId: string, monitors: IMonitor[], range: DebugTraceRange, format: string, count: number): Promise<void> {
    await this.auditLog.record({
      actorId,
      action: "MONITOR_DEBUG_TRACES_EXPORTED",
      targetType: "monitor",
      targetIds: monitors.map((m) => m.id),
      metadata: {
        monitors: monitors.map((m) => m.name),
        from: range.from?.toISOString() ?? null,
        to: range.to?.toISOString() ?? null,
        format,
        count,
      },
    });
  }

  private toDebugState(m: IMonitor | undefined): Record<string, unknown> | null {
    if (!m) return null;
    return {
      id: m.id,
      name: m.name,
      debugMode: m.debugMode === true,
      debugUntil: m.debugUntil ? new Date(m.debugUntil).toISOString() : null,
      debugStartedBy: m.debugStartedBy ?? null,
    };
  }
}
