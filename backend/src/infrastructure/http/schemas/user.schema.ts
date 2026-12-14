// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { z } from "zod";
import { newPasswordSchema, presentedPasswordSchema } from "./common.schema";

const permissionsSchema = z
  .array(
    z.object({
      type: z.enum(["all", "group", "monitor"]),
      value: z.string().max(200).optional(),
    }),
  )
  .max(1_000);

export const createViewerSchema = z.object({
  username: z.string().min(3).max(64),
  email: z.email().max(320).optional().or(z.literal("")),
  password: newPasswordSchema("viewer"),
  permissions: permissionsSchema.optional(),
  isTvSessionEnabled: z.boolean().optional(),
});

export const createAdminSchema = z.object({
  email: z.email().max(320).transform((e) => e.toLowerCase()),
  password: newPasswordSchema("admin"),
});

export const updateViewerPermissionsSchema = z.object({
  permissions: permissionsSchema,
  isTvSessionEnabled: z.boolean().optional(),
});

export const promoteViewerSchema = z.object({
  email: z.email().max(320).transform((e) => e.toLowerCase()).optional(),
});

export const updateAdminSchema = z.object({
  email: z.email().max(320).transform((e) => e.toLowerCase()),
});

export const setAdminBlockedSchema = z.object({
  isBlocked: z.boolean(),
});

export const resetAdminPasswordSchema = z.object({ newPassword: newPasswordSchema("admin") });

export const changeViewerPasswordSchema = z.object({ newPassword: newPasswordSchema("viewer") });

/** La política de la contraseña nueva depende del rol de quien la cambia: se valida en el controller. */
export const changeOwnPasswordSchema = z.object({
  currentPassword: z.string().min(1, "Debes indicar tu contraseña actual").max(1024),
  newPassword: presentedPasswordSchema,
});

export const updatePreferencesSchema = z.object({ themeMode: z.string().max(100).nullable() });
