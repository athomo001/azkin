// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { INotifier, NotificationEvent } from "../../application/ports/services/notifier";
import { MonitorStatus } from "../../domain/value-objects/monitor-status";
import { logger } from "../logger";

/**
 * Implementación de prueba que imprime logs de alertas.
 * Mapeado temporal hasta integrar las estrategias multicanal finales.
 */
export class LogNotifier implements INotifier {
  async notify(event: NotificationEvent): Promise<void> {
    if (event.eventType === "CVE_CRITICAL") {
      logger.warn(`[ALERT] Canal ${event.notificationId} - ${event.cve.cveId} (${event.cve.score}) en ${event.monitors.map((m) => m.name).join(", ")}`);
      return;
    }
    logger.warn(
      `[ALERT] Canal ${event.notificationId} - "${event.monitor.name}" ${MonitorStatus[event.from]} -> ${MonitorStatus[event.to]} (${event.beat.msg ?? "sin mensaje"})`,
    );
  }
}
