// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
/**
 * Catálogo de eventos de alerta disponibles para enrutamiento y plantillas por canal.
 * LATENCY_HIGH y DEFACEMENT quedan reservados en el catálogo (enrutables/plantillables)
 * aunque todavía no existe un checker que los produzca. DEGRADED sí tiene productor real
 * (ver ExecuteCheckUseCase: heurística post-caída y umbral de latencia alta).
 */
export const STATUS_ALERT_EVENT_TYPES = ["DOWN", "RECOVERED", "DEGRADED", "LATENCY_HIGH", "DEFACEMENT"] as const;

/** Eventos de estado de un monitor; `CVE_CRITICAL` es el de las alertas de CVE (spec 11 §5.4). */
export const ALERT_EVENT_TYPES = [...STATUS_ALERT_EVENT_TYPES, "CVE_CRITICAL"] as const;

export type StatusAlertEventType = (typeof STATUS_ALERT_EVENT_TYPES)[number];
export type AlertEventType = (typeof ALERT_EVENT_TYPES)[number];

export function isAlertEventType(value: unknown): value is AlertEventType {
  return typeof value === "string" && (ALERT_EVENT_TYPES as readonly string[]).includes(value);
}
