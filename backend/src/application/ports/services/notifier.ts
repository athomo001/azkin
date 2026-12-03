// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IMonitor } from "../../../domain/entities/monitor";
import { IHeartbeat } from "../../../domain/entities/heartbeat";
import { MonitorStatus } from "../../../domain/value-objects/monitor-status";
import { AlertEventType } from "../../../domain/value-objects/alert-event-type";

export interface NotificationEvent {
  notificationId: string; // ID de la configuración de notificación específica a disparar
  eventType: AlertEventType; // Evento de alerta (para enrutamiento y selección de plantilla)
  monitor: IMonitor;
  from: MonitorStatus;
  to: MonitorStatus;
  beat: IHeartbeat;
  /** Si es true, ignora el filtro de enrutamiento por evento (usado por "enviar prueba"). */
  isTest?: boolean;
}

/**
 * Puerto (interfaz) para el servicio de envío de alertas multicanal.
 * Desacopla las transiciones de estado de los checkers de las integraciones de mensajería.
 */
export interface INotifier {
  notify(event: NotificationEvent): Promise<void>;
}
