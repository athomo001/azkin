// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Router } from "express";
import { PushController } from "../controllers/push.controller";
import { asyncHandler } from "../middlewares/async-handler";
import { makePushRateLimiters } from "../middlewares/rate-limit";

/**
 * QA-020: `GET /api/v1/push/:pushToken` — público, sin JWT (lo llaman cronjobs y scripts). Se
 * acepta también POST para los clientes que no pueden hacer GET. Rate limit por IP y por token.
 */
export function pushRoutes(controller: PushController): Router {
  const router = Router();
  const limiters = makePushRateLimiters();
  router.get("/:pushToken", ...limiters, asyncHandler(controller.receive));
  router.post("/:pushToken", ...limiters, asyncHandler(controller.receive));
  return router;
}
