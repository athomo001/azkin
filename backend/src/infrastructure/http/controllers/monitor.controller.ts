// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Request, Response } from "express";
import { CreateMonitorUseCase } from "../../../application/use-cases/monitors/create-monitor.usecase";
import { ListMonitorsUseCase } from "../../../application/use-cases/monitors/list-monitors.usecase";
import { UpdateMonitorUseCase } from "../../../application/use-cases/monitors/update-monitor.usecase";
import { DeleteMonitorUseCase } from "../../../application/use-cases/monitors/delete-monitor.usecase";
import { BulkDeleteMonitorsUseCase } from "../../../application/use-cases/monitors/bulk-delete-monitors.usecase";
import { BulkImportMonitorsFromCsvUseCase } from "../../../application/use-cases/backup/bulk-import-monitors-from-csv.usecase";
import { ExportMonitorAssetsUseCase } from "../../../application/use-cases/monitors/export-monitor-assets.usecase";
import { ImportMonitorAssetsUseCase } from "../../../application/use-cases/monitors/import-monitor-assets.usecase";
import { BulkAssignNotificationUseCase } from "../../../application/use-cases/monitors/bulk-assign-notification.usecase";
import { BulkUpdateMonitorsUseCase } from "../../../application/use-cases/monitors/bulk-update-monitors.usecase";
import { ValidationError } from "../../../domain/errors/domain-error";
import { toMonitorResponse } from "../presenters/monitor.presenter";

export class MonitorController {
  constructor(
    private readonly createUseCase: CreateMonitorUseCase,
    private readonly listUseCase: ListMonitorsUseCase,
    private readonly updateUseCase: UpdateMonitorUseCase,
    private readonly deleteUseCase: DeleteMonitorUseCase,
    private readonly bulkDeleteUseCase: BulkDeleteMonitorsUseCase,
    private readonly bulkImportCsvUseCase: BulkImportMonitorsFromCsvUseCase,
    private readonly exportAssetsUseCase: ExportMonitorAssetsUseCase,
    private readonly importAssetsUseCase: ImportMonitorAssetsUseCase,
    private readonly bulkAssignNotificationUseCase: BulkAssignNotificationUseCase,
    private readonly bulkUpdateMonitorsUseCase: BulkUpdateMonitorsUseCase,
  ) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const monitors = await this.listUseCase.execute(
      req.userId!,
      req.userRole!,
      req.adminId!,
      req.permissions!,
    );
    res.status(200).json(monitors.map((m) => toMonitorResponse(m, req.userRole!)));
  };

  create = async (req: Request, res: Response): Promise<void> => {
    // req.adminId resuelve al propietario efectivo (para un admin, es su propio id;
    // requireRole("admin") ya bloquea a los viewers antes de llegar aquí).
    const monitor = await this.createUseCase.execute({ userId: req.adminId!, ...req.body });
    res.status(201).json(toMonitorResponse(monitor, req.userRole!));
  };

  update = async (req: Request, res: Response): Promise<void> => {
    // Se realiza un cast explícito de req.params.id a string debido a que en Express 5
    // los parámetros de ruta pueden resolverse como string | string[].
    const id = req.params.id as string;
    const monitor = await this.updateUseCase.execute(req.adminId!, id, req.body);
    res.status(200).json(toMonitorResponse(monitor, req.userRole!));
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    // Se realiza un cast explícito de req.params.id a string por compatibilidad de tipos con Express 5.
    const id = req.params.id as string;
    await this.deleteUseCase.execute(req.adminId!, id);
    res.status(204).send();
  };

  bulkRemove = async (req: Request, res: Response): Promise<void> => {
    const ids = req.body.ids;
    if (!Array.isArray(ids) || ids.length === 0 || !ids.every((id) => typeof id === "string")) {
      throw new ValidationError("Se requiere un arreglo 'ids' no vacío de strings");
    }
    const result = await this.bulkDeleteUseCase.execute(req.adminId!, ids);
    res.status(200).json(result);
  };

  bulkImportCsv = async (req: Request, res: Response): Promise<void> => {
    const csv = req.body.csv;
    if (typeof csv !== "string" || !csv.trim()) {
      throw new ValidationError("Se requiere el campo 'csv' con el contenido del archivo");
    }
    const result = await this.bulkImportCsvUseCase.execute({ userId: req.adminId!, csv });
    res.status(200).json(result);
  };

  exportAssets = async (_req: Request, res: Response): Promise<void> => {
    const monitors = await this.exportAssetsUseCase.execute();
    res.status(200).json({ version: "1.0", exportedAt: new Date().toISOString(), monitors });
  };

  importAssets = async (req: Request, res: Response): Promise<void> => {
    const monitors = req.body.monitors;
    if (!Array.isArray(monitors) || monitors.length === 0) {
      throw new ValidationError("Se requiere un arreglo 'monitors' no vacío");
    }
    const result = await this.importAssetsUseCase.execute({ userId: req.adminId!, monitors });
    res.status(200).json(result);
  };

  bulkAssignNotification = async (req: Request, res: Response): Promise<void> => {
    const { monitorIds, notificationId, action } = req.body;
    if (!Array.isArray(monitorIds) || monitorIds.length === 0 || !monitorIds.every((id) => typeof id === "string")) {
      throw new ValidationError("Se requiere un arreglo 'monitorIds' no vacío de strings");
    }
    if (typeof notificationId !== "string" || !notificationId) {
      throw new ValidationError("Se requiere el campo 'notificationId'");
    }
    if (action !== "add" && action !== "remove") {
      throw new ValidationError("El campo 'action' debe ser 'add' o 'remove'");
    }
    const result = await this.bulkAssignNotificationUseCase.execute({
      actorId: req.adminId!,
      monitorIds,
      notificationId,
      action,
    });
    res.status(200).json(result);
  };

  bulkUpdate = async (req: Request, res: Response): Promise<void> => {
    const { monitorIds, patch } = req.body;
    const result = await this.bulkUpdateMonitorsUseCase.execute({
      actorId: req.adminId!,
      monitorIds,
      patch,
    });
    res.status(200).json(result);
  };
}
