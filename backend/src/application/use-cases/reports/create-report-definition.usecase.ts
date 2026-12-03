// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  CreateReportDefinitionData,
  IReportDefinitionRepository,
} from "../../ports/repositories/report-definition-repository";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { IReportDefinition } from "../../../domain/entities/report-definition";
import { ValidationError } from "../../../domain/errors/domain-error";
import { computeNextRunAt, todayInTimeZone, toReportSchedule } from "../../services/report-schedule";
import { getErrorMessage } from "../../services/get-error-message";

export type CreateReportDefinitionInput = Omit<CreateReportDefinitionData, "nextRunAt">;

/**
 * Caso de uso para crear una definición de informe periódico de disponibilidad (AZ-045).
 * Calcula `nextRunAt` en la zona horaria de la definición (QA-001).
 */
export class CreateReportDefinitionUseCase {
  constructor(
    private readonly reports: IReportDefinitionRepository,
    private readonly auditLog: IAuditLogRepository,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async execute(input: CreateReportDefinitionInput): Promise<IReportDefinition> {
    const now = this.clock();
    const data: CreateReportDefinitionInput = {
      ...input,
      // "Cada X días" sin fecha de inicio arranca hoy (en la zona de la definición).
      startDate:
        input.frequency === "interval" && !input.startDate ? todayInTimeZone(input.timezone, now) : input.startDate,
    };

    let nextRunAt: Date;
    try {
      nextRunAt = computeNextRunAt(toReportSchedule(data), now);
    } catch (err) {
      throw new ValidationError(`Programación de informe inválida: ${getErrorMessage(err)}`);
    }

    const definition = await this.reports.create({ ...data, nextRunAt: data.enabled ? nextRunAt : null });

    await this.auditLog.record({
      actorId: input.createdBy,
      action: "REPORT_CREATE",
      targetType: "report-definition",
      targetIds: [definition.id],
      metadata: { name: definition.name, frequency: definition.frequency, scope: definition.scope },
    });

    return definition;
  }
}
