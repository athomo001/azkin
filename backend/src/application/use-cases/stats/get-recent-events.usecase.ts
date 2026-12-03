// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IMonitorRepository } from "../../ports/repositories/monitor-repository";
import { IHeartbeatRepository } from "../../ports/repositories/heartbeat-repository";
import { filterMonitorsByPermission } from "../../services/monitor-access-policy";
import { isDebugActive } from "../../services/debug-mode";
import { EventStatusLabel, toEventStatusLabel } from "../../../domain/value-objects/monitor-status";

export interface RecentEventOutput {
  monitorId: string;
  monitorName: string;
  target: string;
  timestamp: string;
  status: EventStatusLabel;
  ping: number | null;
  msg: string | null;
  errorCode: string | null;
  debug: boolean;
}

/**
 * Caso de uso para obtener los últimos eventos (heartbeats) de los monitores autorizados
 * para un usuario (Admin o Viewer). Reemplaza el acceso directo a Mongoose que antes vivía
 * dentro de `StatsController`, reutilizando la misma política de acceso que
 * `ListMonitorsUseCase`/`GetGroupsUseCase`.
 */
export class GetRecentEventsUseCase {
  constructor(
    private readonly monitors: IMonitorRepository,
    private readonly heartbeats: IHeartbeatRepository,
  ) {}

  async execute(
    _userId: string,
    role: string,
    _adminId: string,
    permissions: { type: string; value?: string }[],
    limit = 30,
  ): Promise<RecentEventOutput[]> {
    const allMonitors = await this.monitors.findAll();
    const userMonitors = filterMonitorsByPermission(allMonitors, role, permissions);

    // QA-036: los monitores en modo debug no deben inundar ni disparar incidentes en la
    // bitácora global del dashboard (sus eventos siguen visibles en el detalle del propio monitor).
    const monitorIds = userMonitors.filter((m) => !isDebugActive(m)).map((m) => m.id);
    if (monitorIds.length === 0) return [];

    const events = await this.heartbeats.findLastEventsForMonitors(monitorIds, limit);
    const monitorsMap = new Map(userMonitors.map((m) => [m.id, m]));

    return events.map((event) => {
      const monitor = monitorsMap.get(event.monitorId);
      return {
        monitorId: event.monitorId,
        monitorName: monitor ? monitor.name : "Monitor Eliminado",
        target: monitor ? monitor.target : "",
        timestamp: event.timestamp.toISOString(),
        status: toEventStatusLabel(event.status),
        ping: event.ping,
        msg: event.msg,
        errorCode: event.errorCode ?? null,
        debug: event.debug ?? false,
      };
    });
  }
}
