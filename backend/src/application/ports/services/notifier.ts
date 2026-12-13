// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IMonitor } from "../../../domain/entities/monitor";
import { IHeartbeat } from "../../../domain/entities/heartbeat";
import { MonitorStatus } from "../../../domain/value-objects/monitor-status";
import { StatusAlertEventType } from "../../../domain/value-objects/alert-event-type";

/** Cambio de estado de un monitor. */
export interface StatusNotificationEvent {
  notificationId: string; // ID de la configuración de notificación específica a disparar
  eventType: StatusAlertEventType; // Evento de alerta (para enrutamiento y selección de plantilla)
  monitor: IMonitor;
  from: MonitorStatus;
  to: MonitorStatus;
  beat: IHeartbeat;
  /** Si es true, ignora el filtro de enrutamiento por evento (usado por "enviar prueba"). */
  isTest?: boolean;
}

/** Datos de un CVE para la alerta y sus plantillas (spec 11 §5.4). */
export interface CveAlertInfo {
  cveId: string;
  score: number;
  severity: string;
  vector: string;
  description: string;
  /** Productos y versiones afectados. */
  affected: { name: string; version: string | null }[];
  kev: boolean;
  epssScore: number | null;
  /** Puntuación de OpenCTI cuando es más alta que la de NVD (§8.2). */
  openCtiScore: number | null;
  backportPossible: boolean;
  nvdUrl: string;
  /** Por qué es una segunda alerta: entró a KEV o la puntuación cruzó el umbral. */
  escalation: "kev" | "score" | null;
}

export interface CveAlertMonitor {
  id: string;
  name: string;
  target: string;
}

/** CVE crítico sobre uno o más monitores (`CVE_CRITICAL`). */
export interface CveNotificationEvent {
  notificationId: string;
  eventType: "CVE_CRITICAL";
  cve: CveAlertInfo;
  monitors: CveAlertMonitor[];
  findingIds: string[];
  isTest?: boolean;
}

/** Unión discriminada por `eventType`. */
export type NotificationEvent = StatusNotificationEvent | CveNotificationEvent;

/**
 * Puerto (interfaz) para el servicio de envío de alertas multicanal.
 * Desacopla las transiciones de estado de los checkers de las integraciones de mensajería.
 */
export interface INotifier {
  notify(event: NotificationEvent): Promise<void>;
}
