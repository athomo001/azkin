// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
/**
 * Estado de un check. Numérico para compacidad en la colección time-series.
 */
export enum MonitorStatus {
  DOWN = 0,
  UP = 1,
  PENDING = 2,
  MAINTENANCE = 3,
  DEGRADED = 4,
}

export type EventStatusLabel = "UP" | "DOWN" | "PENDING" | "MAINTENANCE" | "DEGRADED";

/**
 * Reduce un status numérico a la etiqueta que consumen las tablas de "eventos recientes"
 * (get-recent-events/get-monitor-events/get-group-events).
 *
 * QA-037: PENDING (un fallo dentro del período de reintentos, que todavía no es una caída
 * confirmada ni dispara alerta) tiene su propia etiqueta. Antes se reducía a "DOWN" y un fallo
 * transitorio que se recuperaba en el reintento aparecía en el historial como una caída real.
 */
export function toEventStatusLabel(status: MonitorStatus): EventStatusLabel {
  if (status === MonitorStatus.UP) return "UP";
  if (status === MonitorStatus.PENDING) return "PENDING";
  if (status === MonitorStatus.MAINTENANCE) return "MAINTENANCE";
  if (status === MonitorStatus.DEGRADED) return "DEGRADED";
  return "DOWN";
}
