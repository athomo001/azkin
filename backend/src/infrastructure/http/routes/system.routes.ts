// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { RequestHandler, Router } from "express";
import { SystemController } from "../controllers/system.controller";
import { asyncHandler } from "../middlewares/async-handler";
import { requireRole } from "../middlewares/require-role";
import { validateBody } from "../middlewares/validate";
import { monitoringEngineSettingsSchema } from "../schemas/system.schema";
import { sendTestEmailSchema, setAppSmtpChannelSchema } from "../schemas/bulk.schema";

export function systemRoutes(controller: SystemController, authGuard: RequestHandler): Router {
  const router = Router();
  // Ruta pública (solo devuelve `{ visible: boolean }`) para que Login y Dashboard decidan si
  // mostrar el aviso de patrocinio sin exponer datos internos de la instancia.
  router.get("/sponsor-status", asyncHandler(controller.getSponsorStatus));

  router.get("/instance-identity", authGuard, requireRole("admin"), asyncHandler(controller.getInstanceIdentity));
  router.get("/smtp", authGuard, requireRole("admin"), asyncHandler(controller.getSmtpStatus));
  router.post("/smtp/test", authGuard, requireRole("admin"), validateBody(sendTestEmailSchema), asyncHandler(controller.sendTestEmail));
  router.get("/smtp/channel", authGuard, requireRole("admin"), asyncHandler(controller.getAppSmtpChannel));
  router.put("/smtp/channel", authGuard, requireRole("admin"), validateBody(setAppSmtpChannelSchema), asyncHandler(controller.setAppSmtpChannel));
  router.get("/monitoring-settings", authGuard, requireRole("admin"), asyncHandler(controller.getMonitoringEngineSettings));
  router.put(
    "/monitoring-settings",
    authGuard,
    requireRole("admin"),
    validateBody(monitoringEngineSettingsSchema),
    asyncHandler(controller.setMonitoringEngineSettings),
  );
  return router;
}
