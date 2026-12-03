// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IMonitorRepository } from "../../ports/repositories/monitor-repository";
import { IHeartbeatRepository } from "../../ports/repositories/heartbeat-repository";
import { filterMonitorsByPermission } from "../../services/monitor-access-policy";
import { ERROR_CODE_HINTS, CheckErrorCode } from "../../services/check-error-code";
import { IHeartbeat } from "../../../domain/entities/heartbeat";
import { MonitorStatus } from "../../../domain/value-objects/monitor-status";
import { NotFoundError } from "../../../domain/errors/domain-error";

export interface MonitorFlappingOutput {
  windowHours: number;
  checks: number;
  /** Cambios entre estados confirmados (UP / DOWN / DEGRADED) en la ventana. */
  transitions: number;
  /** Chequeos fallidos (DOWN o PENDING). */
  failures: number;
  /** Fallos que se recuperaron en el reintento siguiente (no fueron caídas reales). */
  recoveredOnRetry: number;
  topErrorCode: string | null;
  topErrorCount: number;
  topErrorHint: string | null;
  errors: { errorCode: string; count: number }[];
}

const CONFIRMED = new Set([MonitorStatus.UP, MonitorStatus.DOWN, MonitorStatus.DEGRADED]);

/** Resume una secuencia de heartbeats en orden cronológico. */
export function summarizeFlapping(beats: IHeartbeat[], windowHours: number): MonitorFlappingOutput {
  let transitions = 0;
  let failures = 0;
  let recoveredOnRetry = 0;
  let prevConfirmed: MonitorStatus | null = null;
  let prev: MonitorStatus | null = null;
  const errors = new Map<string, number>();
  for (const beat of beats) {
    if (beat.status === MonitorStatus.DOWN || beat.status === MonitorStatus.PENDING) failures++;
    if (prev === MonitorStatus.PENDING && beat.status === MonitorStatus.UP) recoveredOnRetry++;
    if (CONFIRMED.has(beat.status)) {
      if (prevConfirmed !== null && prevConfirmed !== beat.status) transitions++;
      prevConfirmed = beat.status;
    }
    if (beat.errorCode) errors.set(beat.errorCode, (errors.get(beat.errorCode) ?? 0) + 1);
    prev = beat.status;
  }
  const sorted = [...errors.entries()].sort((a, b) => b[1] - a[1]).map(([errorCode, count]) => ({ errorCode, count }));
  const top = sorted[0];
  return {
    windowHours,
    checks: beats.length,
    transitions,
    failures,
    recoveredOnRetry,
    topErrorCode: top?.errorCode ?? null,
    topErrorCount: top?.count ?? 0,
    topErrorHint: top ? (ERROR_CODE_HINTS[top.errorCode as CheckErrorCode] ?? null) : null,
    errors: sorted,
  };
}

/**
 * QA-035 (punto 4): resumen de "caídas cortas" (flapping) de un monitor en las últimas 24 h —
 * cuántos cambios de estado hubo y cuál fue el motivo de fallo más frecuente. Disponible para
 * cualquier monitor (no requiere modo debug); respeta los permisos del Viewer.
 */
export class GetMonitorFlappingUseCase {
  constructor(
    private readonly monitors: IMonitorRepository,
    private readonly heartbeats: IHeartbeatRepository,
  ) {}

  async execute(role: string, permissions: { type: string; value?: string }[], monitorId: string, windowHours = 24): Promise<MonitorFlappingOutput> {
    const monitor = await this.monitors.findById(monitorId);
    if (!monitor || filterMonitorsByPermission([monitor], role, permissions).length === 0) {
      throw new NotFoundError("Monitor no encontrado");
    }
    const beats = await this.heartbeats.findHistoryForMonitors([monitorId], windowHours * 60 * 60 * 1000);
    // findHistoryForMonitors devuelve los más recientes primero.
    const chronological = [...beats].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    return summarizeFlapping(chronological, windowHours);
  }
}
