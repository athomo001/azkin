// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IMonitorRepository } from "../../ports/repositories/monitor-repository";

/**
 * Caso de uso para exportar los monitores configurados como activos portables ("assets"),
 * listos para importarse en otra instancia de Azkin.
 *
 * A diferencia de un respaldo completo (CreateBackupUseCase), que preserva `notificationIds`
 * porque se restaura en la MISMA instancia, aquí se descartan también `notificationIds` y
 * `pushToken`: los canales de notificación de origen no existen en destino, y un pushToken
 * reutilizado entre instancias distintas sería una colisión de identidad, no una migración real.
 */
export class ExportMonitorAssetsUseCase {
  constructor(private readonly monitors: IMonitorRepository) {}

  async execute() {
    const list = await this.monitors.findAll();
    return list.map((m) => {
      // QA-036: el modo debug es un estado temporal de diagnóstico, no configuración del activo.
      const { id, userId, createdAt, updatedAt, notificationIds, pushToken, debugMode, debugUntil, debugStartedBy, ...asset } = m;
      return asset;
    });
  }
}
