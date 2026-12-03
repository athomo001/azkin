// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  IReportDefinitionRepository,
  UpdateReportDefinitionData,
} from "../../ports/repositories/report-definition-repository";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { diffFields } from "../../services/diff-fields";
import { IReportDefinition } from "../../../domain/entities/report-definition";
import { NotFoundError, ValidationError } from "../../../domain/errors/domain-error";
import { computeNextRunAt, todayInTimeZone, toReportSchedule } from "../../services/report-schedule";
import { getErrorMessage } from "../../services/get-error-message";

/**
 * Caso de uso para editar una definición de informe (nombre, alcance, horario, destinatarios).
 * Siempre recalcula `nextRunAt` a partir de la programación resultante (QA-001): un cambio de
 * hora/zona/frecuencia surte efecto en el próximo envío, sin esperar a que pase el anterior.
 */
export class UpdateReportDefinitionUseCase {
  constructor(
    private readonly reports: IReportDefinitionRepository,
    private readonly auditLog: IAuditLogRepository,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async execute(actorId: string, id: string, data: UpdateReportDefinitionData): Promise<IReportDefinition> {
    const existing = await this.reports.findById(id);
    if (!existing) {
      throw new NotFoundError("Definición de informe no encontrada");
    }

    const now = this.clock();
    const defined = Object.fromEntries(
      Object.entries(data).filter(([, value]) => value !== undefined),
    ) as UpdateReportDefinitionData;
    const merged = { ...existing, ...defined };
    if (merged.frequency === "interval" && !merged.startDate) {
      merged.startDate = todayInTimeZone(merged.timezone, now);
      defined.startDate = merged.startDate;
    }

    let nextRunAt: Date;
    try {
      nextRunAt = computeNextRunAt(toReportSchedule(merged), now);
    } catch (err) {
      throw new ValidationError(`Programación de informe inválida: ${getErrorMessage(err)}`);
    }

    const updated = await this.reports.update(id, { ...defined, nextRunAt: merged.enabled ? nextRunAt : null });
    if (!updated) {
      throw new NotFoundError("Definición de informe no encontrada");
    }

    await this.auditLog.record({
      actorId,
      action: "REPORT_UPDATE",
      targetType: "report-definition",
      targetIds: [id],
      metadata: {
        changes: diffFields(existing as unknown as Record<string, unknown>, defined as unknown as Record<string, unknown>),
      },
    });

    return updated;
  }
}
