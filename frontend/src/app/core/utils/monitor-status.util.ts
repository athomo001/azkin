// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
export type MonitorStatusStr = 'UP' | 'DOWN' | 'PENDING' | 'MAINTENANCE' | 'DEGRADED';

export type MonitorStatusLike = {
  isActive?: boolean;
  debugMode?: boolean;
  status?: MonitorStatusStr | string | number | null;
};

/**
 * Normaliza el estado de un monitor/heartbeat recibido del backend (numérico 0/1/2/3/4 o string)
 * a la representación textual usada en el frontend. Única fuente de verdad —
 * antes duplicada en 8 puntos entre monitor.service.ts y dashboard.ts, con una divergencia real:
 * las variantes de create()/update() omitían la rama explícita de PENDING.
 */
export function normalizeMonitorStatus(raw: unknown): MonitorStatusStr {
  if (raw === 1 || raw === 'UP') return 'UP';
  if (raw === 0 || raw === 'DOWN') return 'DOWN';
  if (raw === 2 || raw === 'PENDING') return 'PENDING';
  if (raw === 3 || raw === 'MAINTENANCE') return 'MAINTENANCE';
  if (raw === 4 || raw === 'DEGRADED') return 'DEGRADED';
  return 'PENDING';
}

export function countActiveMonitorsByStatus<T extends MonitorStatusLike>(monitors: T[], status: MonitorStatusStr): number {
  return monitors.filter((monitor) => monitor.isActive !== false && !monitor.debugMode && monitor.status === status).length;
}
