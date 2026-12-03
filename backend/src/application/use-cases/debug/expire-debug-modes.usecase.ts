// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IMonitorRepository } from "../../ports/repositories/monitor-repository";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { IScheduler } from "../../ports/services/scheduler";
import { isDebugActive } from "../../services/debug-mode";

/**
 * QA-036: lo corre el tick por minuto. Apaga los modos debug vencidos y lo deja en la auditoría
 * (MONITOR_DEBUG_EXPIRED), así ningún monitor queda olvidado sin alertas. El motor ya ignora un
 * debug vencido aunque este tick todavía no haya corrido (ver isDebugActive).
 */
export class ExpireDebugModesUseCase {
  constructor(
    private readonly monitors: IMonitorRepository,
    private readonly scheduler: IScheduler,
    private readonly auditLog: IAuditLogRepository,
  ) {}

  async execute(now = new Date()): Promise<number> {
    const inDebug = await this.monitors.findInDebug();
    let expired = 0;
    for (const monitor of inDebug) {
      if (isDebugActive(monitor, now)) continue;
      const updated = await this.monitors.update(monitor.id, { debugMode: false, debugUntil: null, debugStartedBy: null });
      if (!updated) continue;
      if (updated.isActive) this.scheduler.reschedule(updated);
      expired++;
      await this.auditLog.record({
        actorId: null,
        action: "MONITOR_DEBUG_EXPIRED",
        targetType: "monitor",
        targetIds: [monitor.id],
        metadata: { monitorName: monitor.name, debugUntil: monitor.debugUntil ? new Date(monitor.debugUntil).toISOString() : null },
      });
    }
    return expired;
  }
}
