// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IMaintenanceRepository } from "../../ports/repositories/maintenance-repository";
import { IMaintenanceWindow } from "../../../domain/entities/maintenance-window";

/**
 * Caso de uso para listar todas las ventanas de mantenimiento (activas e históricas),
 * sin aislamiento por tenant — mismo criterio que canales de notificación.
 */
export class ListMaintenanceWindowsUseCase {
  constructor(private readonly maintenance: IMaintenanceRepository) {}

  async execute(): Promise<IMaintenanceWindow[]> {
    return this.maintenance.findAll();
  }
}
