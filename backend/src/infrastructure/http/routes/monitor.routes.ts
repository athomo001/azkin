// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Router } from "express";
import { MonitorController } from "../controllers/monitor.controller";
import { asyncHandler } from "../middlewares/async-handler";
import { requireRole } from "../middlewares/require-role";
import { validateBody } from "../middlewares/validate";
import { createMonitorSchema, updateMonitorSchema, bulkUpdateMonitorsSchema } from "../schemas/monitor.schema";
import { bulkAssignNotificationSchema, bulkDeleteMonitorsSchema, bulkImportCsvSchema, importAssetsSchema } from "../schemas/bulk.schema";
import { requireObjectIdParam } from "../middlewares/validate-params";

export function monitorRoutes(controller: MonitorController): Router {
  const router = Router();
  requireObjectIdParam(router);
  router.get("/", asyncHandler(controller.list));
  router.get("/export", requireRole("admin"), asyncHandler(controller.exportAssets));
  router.post("/", requireRole("admin"), validateBody(createMonitorSchema), asyncHandler(controller.create));
  router.post("/bulk-delete", requireRole("admin"), validateBody(bulkDeleteMonitorsSchema), asyncHandler(controller.bulkRemove));
  router.post("/bulk-import", requireRole("admin"), validateBody(bulkImportCsvSchema), asyncHandler(controller.bulkImportCsv));
  router.post("/import-assets", requireRole("admin"), validateBody(importAssetsSchema), asyncHandler(controller.importAssets));
  router.post("/bulk-assign-notification", requireRole("admin"), validateBody(bulkAssignNotificationSchema), asyncHandler(controller.bulkAssignNotification));
  router.post("/bulk-update", requireRole("admin"), validateBody(bulkUpdateMonitorsSchema), asyncHandler(controller.bulkUpdate));
  router.put("/:id", requireRole("admin"), validateBody(updateMonitorSchema), asyncHandler(controller.update));
  router.delete("/:id", requireRole("admin"), asyncHandler(controller.remove));
  return router;
}
