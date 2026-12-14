// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Router } from "express";
import { UserController } from "../controllers/user.controller";
import { asyncHandler } from "../middlewares/async-handler";
import { requireRole } from "../middlewares/require-role";
import { validateBody } from "../middlewares/validate";
import {
  createAdminSchema,
  createViewerSchema,
  updateViewerPermissionsSchema,
  promoteViewerSchema,
  updateAdminSchema,
  setAdminBlockedSchema,
  resetAdminPasswordSchema,
  changeOwnPasswordSchema,
  changeViewerPasswordSchema,
  updatePreferencesSchema,
} from "../schemas/user.schema";
import { requireObjectIdParam } from "../middlewares/validate-params";

export function userRoutes(controller: UserController): Router {
  const router = Router();
  requireObjectIdParam(router);
  router.get("/", requireRole("admin"), asyncHandler(controller.list));
  router.post("/", requireRole("admin"), validateBody(createViewerSchema), asyncHandler(controller.create));
  router.post("/admins", requireRole("admin"), validateBody(createAdminSchema), asyncHandler(controller.createAdmin));
  router.get("/admins", requireRole("admin"), asyncHandler(controller.listAdmins));
  router.put("/admins/:id", requireRole("admin"), validateBody(updateAdminSchema), asyncHandler(controller.updateAdmin));
  router.put("/admins/:id/password", requireRole("admin"), validateBody(resetAdminPasswordSchema), asyncHandler(controller.resetAdminPassword));
  router.put(
    "/admins/:id/block",
    requireRole("admin"),
    validateBody(setAdminBlockedSchema),
    asyncHandler(controller.setAdminBlocked),
  );
  router.delete("/admins/:id", requireRole("admin"), asyncHandler(controller.deleteAdmin));
  // Rutas de perfil propio (accesibles para cualquier rol autenticado)
  router.put("/profile/password", validateBody(changeOwnPasswordSchema), asyncHandler(controller.changeOwnPassword));
  router.post("/profile/logout-all", asyncHandler(controller.logoutAll));
  router.put("/preferences", validateBody(updatePreferencesSchema), asyncHandler(controller.updatePreferences));
  // Rutas de gestión de viewers (admin sobre sus propios viewers)
  router.put("/:id/password", requireRole("admin"), validateBody(changeViewerPasswordSchema), asyncHandler(controller.changeViewerPassword));
  router.put(
    "/:id/permissions",
    requireRole("admin"),
    validateBody(updateViewerPermissionsSchema),
    asyncHandler(controller.updatePermissions),
  );
  router.post(
    "/:id/promote",
    requireRole("admin"),
    validateBody(promoteViewerSchema),
    asyncHandler(controller.promoteViewer),
  );
  router.delete("/:id", requireRole("admin"), asyncHandler(controller.remove));
  return router;
}
