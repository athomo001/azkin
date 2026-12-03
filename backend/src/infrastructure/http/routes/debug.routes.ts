// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Router } from "express";
import { DebugController } from "../controllers/debug.controller";
import { asyncHandler } from "../middlewares/async-handler";
import { requireRole } from "../middlewares/require-role";
import { validateBody } from "../middlewares/validate";
import { requireObjectIdParam } from "../middlewares/validate-params";
import { applyRecommendationsSchema, bulkSetDebugSchema, exportDebugSchema, setMonitorDebugSchema } from "../schemas/bulk.schema";

/**
 * QA-035/036: modo debug y "Probar ahora" — exclusivo de Admin (los Viewers solo ven la etiqueta
 * DEBUG en el dashboard). Router propio: no se monta en la API pública de API keys.
 */
export function debugRoutes(controller: DebugController): Router {
  const router = Router();
  requireObjectIdParam(router);
  router.use(requireRole("admin"));
  router.get("/monitors", asyncHandler(controller.overview));
  router.post("/bulk", validateBody(bulkSetDebugSchema), asyncHandler(controller.bulkSetDebug));
  router.post("/export", validateBody(exportDebugSchema), asyncHandler(controller.exportMany));
  router.get("/traces/count", asyncHandler(controller.countTraces));
  router.delete("/traces", asyncHandler(controller.deleteAllTraces));
  router.post("/monitors/:id", validateBody(setMonitorDebugSchema), asyncHandler(controller.setMonitorDebug));
  router.post("/monitors/:id/check-now", asyncHandler(controller.runCheckNow));
  router.get("/monitors/:id/traces", asyncHandler(controller.listTraces));
  router.delete("/monitors/:id/traces", asyncHandler(controller.deleteMonitorTraces));
  router.get("/monitors/:id/summary", asyncHandler(controller.summary));
  router.get("/monitors/:id/export", asyncHandler(controller.exportMonitor));
  router.post("/monitors/:id/apply-recommendations", validateBody(applyRecommendationsSchema), asyncHandler(controller.applyRecommendations));
  return router;
}
