// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Router } from "express";
import { ApiKeyController } from "../controllers/api-key.controller";
import { asyncHandler } from "../middlewares/async-handler";
import { requireRole } from "../middlewares/require-role";
import { validateBody } from "../middlewares/validate";
import { createApiKeySchema } from "../schemas/api-key.schema";
import { requireObjectIdParam } from "../middlewares/validate-params";

export function apiKeyRoutes(controller: ApiKeyController): Router {
  const router = Router();
  requireObjectIdParam(router);
  router.post("/", requireRole("admin"), validateBody(createApiKeySchema), asyncHandler(controller.create));
  router.get("/", requireRole("admin"), asyncHandler(controller.list));
  router.delete("/:id", requireRole("admin"), asyncHandler(controller.revoke));
  // Borrado permanente (a diferencia de DELETE /:id, que solo revoca) — ruta propia para no
  // romper el contrato ya documentado de DELETE /:id.
  router.delete("/:id/purge", requireRole("admin"), asyncHandler(controller.delete));
  return router;
}
