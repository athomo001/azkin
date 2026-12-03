// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { requireObjectIdParam } from "../middlewares/validate-params";
import { Router } from "express";
import { StatsController } from "../controllers/stats.controller";
import { asyncHandler } from "../middlewares/async-handler";

export function statsRoutes(controller: StatsController): Router {
  const router = Router();
  requireObjectIdParam(router);
  router.get("/monitor/:id/history", asyncHandler(controller.history));
  router.get("/monitor/:id/events", asyncHandler(controller.monitorEvents));
  router.get("/monitor/:id/flapping", asyncHandler(controller.monitorFlapping));
  router.get("/groups", asyncHandler(controller.groups));
  router.get("/groups/:groupName/overview", asyncHandler(controller.groupOverview));
  router.get("/groups/:groupName/events", asyncHandler(controller.groupEvents));
  router.get("/recent", asyncHandler(controller.recentEvents));
  return router;
}
