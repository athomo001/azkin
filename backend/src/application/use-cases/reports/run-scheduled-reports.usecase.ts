// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { SendReportEmailUseCase } from "./send-report-email.usecase";
import { IReportDefinitionRepository } from "../../ports/repositories/report-definition-repository";
import { getErrorMessage } from "../../services/get-error-message";
import { computeNextRunAt, toReportSchedule } from "../../services/report-schedule";
import { logger } from "../../../infrastructure/logger";

/**
 * Si un envío se detecta con más de este retraso respecto de su `nextRunAt` (ej. el backend estuvo
 * caído), NO se envía: se reprograma al siguiente. Así el informe nunca llega a una hora distinta
 * de la configurada — uno de los síntomas reportados ("de repente me llega a cualquier hora").
 */
export const LATE_SEND_GRACE_MS = 60 * 60 * 1000;

export interface ScheduledReportRunResult {
  definitionId: string;
  name: string;
  success: boolean;
  skipped?: boolean;
  error?: string;
}

/**
 * Invocado por el tick del cron (cada minuto, ver composition-root.ts). Para cada definición
 * habilitada:
 *  - sin `nextRunAt` (definición antigua, sin programación calculada): solo se calcula y guarda, no se envía;
 *  - con `nextRunAt` futuro: nada;
 *  - con `nextRunAt` vencido: se reclama atómicamente (`claimRun`) reprogramando al siguiente
 *    instante ANTES de enviar — así un fallo de SMTP no provoca reintentos en cada tick ni envíos
 *    duplicados entre réplicas — y luego se envía, salvo que el retraso supere la gracia.
 * Un fallo en una definición no detiene el resto.
 */
export class RunScheduledReportsUseCase {
  constructor(
    private readonly reports: IReportDefinitionRepository,
    private readonly sendReportEmail: SendReportEmailUseCase,
  ) {}

  async execute(now: Date = new Date()): Promise<ScheduledReportRunResult[]> {
    const definitions = await this.reports.findEnabled();
    const results: ScheduledReportRunResult[] = [];

    for (const definition of definitions) {
      let next: Date;
      try {
        next = computeNextRunAt(toReportSchedule(definition), now);
      } catch (err) {
        const message = `Programación inválida: ${getErrorMessage(err)}`;
        logger.error(`[Reports] "${definition.name}": ${message}`);
        await this.reports.markFailed(definition.id, message);
        continue;
      }

      if (!definition.nextRunAt) {
        await this.reports.setNextRunAt(definition.id, next);
        continue;
      }
      if (definition.nextRunAt.getTime() > now.getTime()) continue;

      const claimed = await this.reports.claimRun(definition.id, definition.nextRunAt, next);
      if (!claimed) continue; // otro tick/réplica ya lo tomó, o se editó mientras tanto

      const lateMs = now.getTime() - definition.nextRunAt.getTime();
      if (lateMs > LATE_SEND_GRACE_MS) {
        logger.warn(
          `[Reports] "${definition.name}" no se envió: estaba programado para ${definition.nextRunAt.toISOString()} ` +
            `(${Math.round(lateMs / 60000)} min de retraso). Reprogramado para ${next.toISOString()}.`,
        );
        results.push({ definitionId: definition.id, name: definition.name, success: false, skipped: true });
        continue;
      }

      try {
        await this.sendReportEmail.execute(definition, { now });
        results.push({ definitionId: definition.id, name: definition.name, success: true });
      } catch (err) {
        const message = getErrorMessage(err);
        logger.error(`[Reports] Fallo al enviar informe programado "${definition.name}": ${message}`);
        await this.reports.markFailed(definition.id, message);
        results.push({ definitionId: definition.id, name: definition.name, success: false, error: message });
      }
    }
    return results;
  }
}
