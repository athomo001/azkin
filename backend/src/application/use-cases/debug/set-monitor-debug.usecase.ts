// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IMonitorRepository } from "../../ports/repositories/monitor-repository";
import { IMonitorDebugTraceRepository } from "../../ports/repositories/monitor-debug-trace-repository";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { IScheduler } from "../../ports/services/scheduler";
import { computeDebugUntil, DebugDuration, DEFAULT_DEBUG_DURATION } from "../../services/debug-mode";
import { IMonitor } from "../../../domain/entities/monitor";
import { NotFoundError, ValidationError } from "../../../domain/errors/domain-error";

export interface SetMonitorDebugInput {
  actorId: string;
  /** Monitores puntuales, o todos los de un grupo (acción masiva desde el grupo). */
  monitorIds?: string[];
  group?: string;
  enabled: boolean;
  /** Al activar o extender. Por defecto 36 h (decidido en spec/08 QA-036). */
  duration?: DebugDuration;
  /** Al desactivar: borrar también las trazas guardadas. */
  deleteTraces?: boolean;
}

/**
 * QA-036: activa, extiende o desactiva el modo debug de uno o varios monitores. Activar con un
 * monitor ya en debug equivale a extender: el vencimiento se recalcula desde ahora.
 * Cada cambio queda en la auditoría (MONITOR_DEBUG_ON / MONITOR_DEBUG_OFF).
 */
export class SetMonitorDebugUseCase {
  constructor(
    private readonly monitors: IMonitorRepository,
    private readonly scheduler: IScheduler,
    private readonly auditLog: IAuditLogRepository,
    private readonly traces: IMonitorDebugTraceRepository,
  ) {}

  async execute(input: SetMonitorDebugInput): Promise<IMonitor[]> {
    const targets = await this.resolveTargets(input);
    const duration = input.duration ?? DEFAULT_DEBUG_DURATION;
    const debugUntil = input.enabled ? computeDebugUntil(duration) : null;
    const updated: IMonitor[] = [];

    for (const monitor of targets) {
      const result = await this.monitors.update(monitor.id, {
        debugMode: input.enabled,
        debugUntil,
        debugStartedBy: input.enabled ? input.actorId : null,
      });
      if (!result) continue;
      if (result.isActive) this.scheduler.reschedule(result);
      updated.push(result);

      await this.auditLog.record({
        actorId: input.actorId,
        action: input.enabled ? "MONITOR_DEBUG_ON" : "MONITOR_DEBUG_OFF",
        targetType: "monitor",
        targetIds: [monitor.id],
        metadata: input.enabled
          ? { monitorName: monitor.name, duration, debugUntil: debugUntil?.toISOString() ?? null, extended: monitor.debugMode === true }
          : { monitorName: monitor.name, deleteTraces: input.deleteTraces === true },
      });

      if (!input.enabled && input.deleteTraces) {
        const deleted = await this.traces.deleteRange(monitor.id);
        await this.auditLog.record({
          actorId: input.actorId,
          action: "MONITOR_DEBUG_TRACES_DELETED",
          targetType: "monitor",
          targetIds: [monitor.id],
          metadata: { monitorName: monitor.name, from: null, to: null, deleted, reason: "al desactivar el modo debug" },
        });
      }
    }
    return updated;
  }

  private async resolveTargets(input: SetMonitorDebugInput): Promise<IMonitor[]> {
    if (input.group) {
      const all = await this.monitors.findAll();
      const inGroup = all.filter((m) => m.group === input.group);
      if (inGroup.length === 0) throw new NotFoundError(`No hay monitores en el grupo "${input.group}"`);
      return inGroup;
    }
    if (!input.monitorIds || input.monitorIds.length === 0) {
      throw new ValidationError("Indica al menos un monitor o un grupo");
    }
    const found: IMonitor[] = [];
    for (const id of input.monitorIds) {
      const monitor = await this.monitors.findById(id);
      if (!monitor) throw new NotFoundError(`Monitor no encontrado: ${id}`);
      found.push(monitor);
    }
    return found;
  }
}
