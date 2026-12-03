// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Router } from "express";
import { ToolsController } from "../controllers/tools.controller";
import { asyncHandler } from "../middlewares/async-handler";
import { validateBody } from "../middlewares/validate";
import { dnsLookupSchema, dnsReverseLookupSchema } from "../schemas/tools.schema";
import { makeUserRateLimiter } from "../middlewares/rate-limit";

// Sin requireRole: disponible para cualquier rol autenticado (Admin y Viewer), igual que /monitors.
export function toolsRoutes(controller: ToolsController): Router {
  const router = Router();
  // QA-024: 30 consultas por minuto por usuario (las herramientas disparan tráfico DNS real).
  router.use(makeUserRateLimiter(30, 1));
  router.post("/dns-lookup", validateBody(dnsLookupSchema), asyncHandler(controller.dnsLookup));
  router.post("/dns-reverse", validateBody(dnsReverseLookupSchema), asyncHandler(controller.dnsReverseLookup));
  return router;
}
