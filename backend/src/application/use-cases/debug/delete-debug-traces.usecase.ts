// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { DebugTraceRange, IMonitorDebugTraceRepository } from "../../ports/repositories/monitor-debug-trace-repository";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { IMonitorRepository } from "../../ports/repositories/monitor-repository";
import { NotFoundError, ValidationError } from "../../../domain/errors/domain-error";

/**
 * QA-036: borrado manual de trazas — de un monitor (completo o por rango de fechas) o de todos.
 * No cambia el estado del modo debug. Siempre queda registrado (MONITOR_DEBUG_TRACES_DELETED):
 * las trazas se borran, el registro de que se borraron no.
 */
export class DeleteDebugTracesUseCase {
  constructor(
    private readonly traces: IMonitorDebugTraceRepository,
    private readonly monitors: IMonitorRepository,
    private readonly auditLog: IAuditLogRepository,
  ) {}

  /** Cuántas trazas se borrarían (para el modal de confirmación). */
  async preview(monitorId: string | null, range: DebugTraceRange = {}): Promise<number> {
    return this.traces.count(monitorId, range);
  }

  async execute(actorId: string, monitorId: string | null, range: DebugTraceRange = {}): Promise<number> {
    if (range.from && range.to && range.from > range.to) {
      throw new ValidationError("El rango de fechas es inválido (desde > hasta)");
    }
    let monitorName: string | null = null;
    if (monitorId !== null) {
      const monitor = await this.monitors.findById(monitorId);
      if (!monitor) throw new NotFoundError("Monitor no encontrado");
      monitorName = monitor.name;
    }
    const deleted = await this.traces.deleteRange(monitorId, range);
    await this.auditLog.record({
      actorId,
      action: "MONITOR_DEBUG_TRACES_DELETED",
      targetType: "monitor",
      targetIds: monitorId ? [monitorId] : [],
      metadata: {
        scope: monitorId ? "monitor" : "all",
        monitorName,
        from: range.from?.toISOString() ?? null,
        to: range.to?.toISOString() ?? null,
        deleted,
      },
    });
    return deleted;
  }
}
