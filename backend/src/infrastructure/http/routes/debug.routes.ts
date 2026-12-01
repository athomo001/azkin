// Azkin — Autor: Athan Espinoza (GitHub: athomo001)
import { Router } from "express";
import { DebugController } from "../controllers/debug.controller";
import { asyncHandler } from "../middlewares/async-handler";
import { requireRole } from "../middlewares/require-role";

/**
 * QA-035/036: modo debug y "Probar ahora" — exclusivo de Admin (los Viewers solo ven la etiqueta
 * DEBUG en el dashboard). Router propio: no se monta en la API pública de API keys.
 */
export function debugRoutes(controller: DebugController): Router {
  const router = Router();
  router.use(requireRole("admin"));
  router.get("/monitors", asyncHandler(controller.overview));
  router.post("/bulk", asyncHandler(controller.bulkSetDebug));
  router.post("/export", asyncHandler(controller.exportMany));
  router.get("/traces/count", asyncHandler(controller.countTraces));
  router.delete("/traces", asyncHandler(controller.deleteAllTraces));
  router.post("/monitors/:id", asyncHandler(controller.setMonitorDebug));
  router.post("/monitors/:id/check-now", asyncHandler(controller.runCheckNow));
  router.get("/monitors/:id/traces", asyncHandler(controller.listTraces));
  router.delete("/monitors/:id/traces", asyncHandler(controller.deleteMonitorTraces));
  router.get("/monitors/:id/summary", asyncHandler(controller.summary));
  router.get("/monitors/:id/export", asyncHandler(controller.exportMonitor));
  router.post("/monitors/:id/apply-recommendations", asyncHandler(controller.applyRecommendations));
  return router;
}
