// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Request, Response } from "express";
import { CreateReportDefinitionUseCase } from "../../../application/use-cases/reports/create-report-definition.usecase";
import { ListReportDefinitionsUseCase } from "../../../application/use-cases/reports/list-report-definitions.usecase";
import { UpdateReportDefinitionUseCase } from "../../../application/use-cases/reports/update-report-definition.usecase";
import { DeleteReportDefinitionUseCase } from "../../../application/use-cases/reports/delete-report-definition.usecase";
import { SendTestReportUseCase } from "../../../application/use-cases/reports/send-test-report.usecase";
import { DownloadReportPdfUseCase } from "../../../application/use-cases/reports/download-report-pdf.usecase";
import { toReportDefinitionResponse } from "../presenters/report-definition.presenter";

export class ReportController {
  constructor(
    private readonly createUseCase: CreateReportDefinitionUseCase,
    private readonly listUseCase: ListReportDefinitionsUseCase,
    private readonly updateUseCase: UpdateReportDefinitionUseCase,
    private readonly deleteUseCase: DeleteReportDefinitionUseCase,
    private readonly sendTestUseCase: SendTestReportUseCase,
    private readonly downloadPdfUseCase: DownloadReportPdfUseCase,
    /** Zona usada cuando un cliente de la API no envía `timezone` (AZKIN_TIMEZONE). */
    private readonly defaultTimeZone: string = "UTC",
  ) {}

  list = async (_req: Request, res: Response): Promise<void> => {
    const definitions = await this.listUseCase.execute();
    res.status(200).json(definitions.map(toReportDefinitionResponse));
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const createdBy = req.userId!;
    const definition = await this.createUseCase.execute({
      createdBy,
      name: req.body.name,
      enabled: req.body.enabled,
      frequency: req.body.frequency,
      scope: req.body.scope,
      hour: req.body.hour,
      minute: req.body.minute ?? 0,
      dayOfWeek: req.body.dayOfWeek,
      dayOfMonth: req.body.dayOfMonth,
      intervalDays: req.body.intervalDays,
      startDate: req.body.startDate,
      timezone: req.body.timezone ?? this.defaultTimeZone,
      recipientMode: req.body.recipientMode,
      recipientEmails: req.body.recipientEmails,
      includeVulnerabilities: req.body.includeVulnerabilities,
      vulnerabilityMinScore: req.body.vulnerabilityMinScore,
    });
    res.status(201).json(toReportDefinitionResponse(definition));
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const id = req.params.id as string;
    const definition = await this.updateUseCase.execute(req.userId!, id, {
      name: req.body.name,
      enabled: req.body.enabled,
      frequency: req.body.frequency,
      scope: req.body.scope,
      hour: req.body.hour,
      minute: req.body.minute,
      dayOfWeek: req.body.dayOfWeek,
      dayOfMonth: req.body.dayOfMonth,
      intervalDays: req.body.intervalDays,
      startDate: req.body.startDate,
      timezone: req.body.timezone,
      recipientMode: req.body.recipientMode,
      recipientEmails: req.body.recipientEmails,
      includeVulnerabilities: req.body.includeVulnerabilities,
      vulnerabilityMinScore: req.body.vulnerabilityMinScore,
    });
    res.status(200).json(toReportDefinitionResponse(definition));
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    const id = req.params.id as string;
    await this.deleteUseCase.execute(req.userId!, id);
    res.status(204).send();
  };

  sendTest = async (req: Request, res: Response): Promise<void> => {
    const id = req.params.id as string;
    await this.sendTestUseCase.execute(req.userId!, id);
    res.status(200).json({ sent: true });
  };

  downloadPdf = async (req: Request, res: Response): Promise<void> => {
    const id = req.params.id as string;
    const { filename, buffer } = await this.downloadPdfUseCase.execute(id);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.status(200).send(buffer);
  };
}
