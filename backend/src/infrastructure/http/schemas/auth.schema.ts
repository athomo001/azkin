// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { z } from "zod";
import { newPasswordSchema, presentedPasswordSchema } from "./common.schema";

export const registerSchema = z.object({
  email: z
    .email()
    .max(320)
    .transform((e) => e.toLowerCase()),
  // Solo se registra el primer administrador.
  password: newPasswordSchema("admin"),
});

export const forgotPasswordSchema = z.object({
  email: z
    .email()
    .max(320)
    .transform((e) => e.toLowerCase()),
});

/** La política depende del rol de la cuenta del token: se valida en el caso de uso. */
export const resetPasswordSchema = z.object({
  token: z.string().min(1).max(256),
  newPassword: presentedPasswordSchema,
});

export const loginSchema = z.object({
  identifier: z.string().trim().max(320).optional(),
  email: z.string().trim().max(320).optional(),
  password: presentedPasswordSchema,
})
  .refine((v) => !!(v.identifier || v.email), {
    message: "identifier is required",
    path: ["identifier"],
  })
  .transform((v) => ({
    identifier: (v.identifier ?? v.email ?? "").toLowerCase(),
    password: v.password,
  }));
