// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IMonitorRepository } from "../../ports/repositories/monitor-repository";
import {
  HeartbeatSummary,
  IHeartbeatRepository,
} from "../../ports/repositories/heartbeat-repository";
import { IMonitor } from "../../../domain/entities/monitor";
import { MonitorStatus } from "../../../domain/value-objects/monitor-status";
import { NotFoundError } from "../../../domain/errors/domain-error";
import { filterMonitorsByPermission } from "../../services/monitor-access-policy";
import { combineMonitorStatus } from "../../services/combine-monitor-status";
import { isDebugActive } from "../../services/debug-mode";

export interface MonitorHistoryPoints {
  monitorId: string;
  monitorName: string;
  points: {
    timestamp: string; // ISO-8601
    status: MonitorStatus;
    ping: number | null;
    isLocalNetworkDown: boolean;
  }[];
}

export interface GroupOverview {
  group: string;
  overallStatus: MonitorStatus;
  avgPing: number | null;
  monitors: (IMonitor & HeartbeatSummary)[];
  history: MonitorHistoryPoints[];
}

const EMPTY_SUMMARY: HeartbeatSummary = {
  lastStatus: null,
  lastPing: null,
  uptime24h: null,
  lastErrorMsg: null,
  lastCheckedAt: null,
  isLocalNetworkDown: false,
};

/**
 * Caso de uso para obtener el consolidado de estado y métricas de un Monitor Group.
 * Valida los permisos de acceso del Viewer sobre el grupo o al menos un monitor que lo compone.
 */
export class GetGroupOverviewUseCase {
  constructor(
    private readonly monitors: IMonitorRepository,
    private readonly heartbeats: IHeartbeatRepository,
  ) {}

  async execute(
    _userId: string,
    role: string,
    _adminId: string,
    permissions: { type: string; value?: string }[],
    groupName: string,
  ): Promise<GroupOverview> {
    const allMonitors = await this.monitors.findAll();
    const groupMonitorsUnfiltered = allMonitors.filter((m) => m.group === groupName);

    if (groupMonitorsUnfiltered.length === 0) {
      throw new NotFoundError("Grupo no encontrado");
    }

    // El viewer debe tener permiso sobre el Monitor Group específico o sobre al menos uno de los monitores que lo contienen
    const groupMonitors = filterMonitorsByPermission(groupMonitorsUnfiltered, role, permissions);
    if (groupMonitors.length === 0) {
      throw new NotFoundError("Grupo no encontrado");
    }

    const summaries = await this.heartbeats.getSummaries(groupMonitors.map((m) => m.id));
    const monitorsWithStatus = groupMonitors.map((m) => ({
      ...m,
      ...(summaries[m.id] ?? EMPTY_SUMMARY),
    }));

    // Obtener historial detallado por monitor (últimas 24h)
    const historyPromises = groupMonitors.map(async (m) => {
      const beats = await this.heartbeats.findLast24h(m.id);
      return {
        monitorId: m.id,
        monitorName: m.name,
        points: beats.map((b) => ({
          timestamp: b.timestamp.toISOString(),
          status: b.status,
          ping: b.ping,
          isLocalNetworkDown: b.isLocalNetworkDown ?? false,
        })),
      };
    });

    const history = await Promise.all(historyPromises);

    // Se filtran únicamente los monitores activos y fuera de modo debug (QA-036) para no
    // penalizar el estado consolidado del grupo con monitores pausados o en diagnóstico.
    const activeMonitors = monitorsWithStatus.filter((m) => m.isActive && !isDebugActive(m));
    const overallStatus = activeMonitors.length === 0
      ? MonitorStatus.PENDING
      : combineMonitorStatus(activeMonitors.map((m) => m.lastStatus));

    return {
      group: groupName,
      overallStatus,
      avgPing: this.averagePing(monitorsWithStatus),
      monitors: monitorsWithStatus,
      history,
    };
  }

  private averagePing(monitors: (IMonitor & HeartbeatSummary)[]): number | null {
    // Excluye monitores en pausa o en modo debug (QA-036).
    const pings = monitors
      .filter((m) => m.isActive && !isDebugActive(m))
      .map((m) => m.lastPing)
      .filter((p): p is number => p !== null);
    if (pings.length === 0) return null;
    return Math.round(pings.reduce((a, b) => a + b, 0) / pings.length);
  }
}
