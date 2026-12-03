// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Router } from "express";
import { BackupController } from "../controllers/backup.controller";
import { asyncHandler } from "../middlewares/async-handler";
import { requireRole } from "../middlewares/require-role";
import { validateBody } from "../middlewares/validate";
import { requireObjectIdParam } from "../middlewares/validate-params";
import { createBackupSchema, downloadBackupSchema, importBackupSchema, purgeInstanceSchema } from "../schemas/bulk.schema";

export function backupRoutes(controller: BackupController): Router {
  const router = Router();
  requireObjectIdParam(router);
  router.get("/", requireRole("admin"), asyncHandler(controller.list));
  router.post("/", requireRole("admin"), validateBody(createBackupSchema), asyncHandler(controller.create));
  router.post("/import", requireRole("admin"), validateBody(importBackupSchema), asyncHandler(controller.import));
  router.post("/purge", requireRole("admin"), validateBody(purgeInstanceSchema), asyncHandler(controller.purge));
  router.get("/purge-preview", requireRole("admin"), asyncHandler(controller.purgePreview));
  // Debe ir al final: "/:id" matchearía "/purge-preview" como si fuera un id si se registrara antes.
  router.get("/:id", requireRole("admin"), asyncHandler(controller.download));
  // POST para que la contraseña de cifrado del archivo viaje en el body y no en la URL.
  router.post("/:id/download", requireRole("admin"), validateBody(downloadBackupSchema), asyncHandler(controller.download));
  router.delete("/:id", requireRole("admin"), asyncHandler(controller.delete));
  return router;
}
