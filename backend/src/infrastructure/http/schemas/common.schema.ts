// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { z } from "zod";
import { PasswordRole, passwordPolicyError } from "../../../application/services/password-policy";

/** Tope de elementos en las operaciones masivas: evita miles de escrituras con una sola petición. */
export const MAX_BULK_ITEMS = 1_000;

export const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, "Identificador inválido");

export const objectIdListSchema = z.array(objectIdSchema).min(1).max(MAX_BULK_ITEMS);

/** Contraseña nueva según la política del rol (QA-050). */
export function newPasswordSchema(role: PasswordRole) {
  return z.string().superRefine((value, ctx) => {
    const error = passwordPolicyError(value, role);
    if (error) ctx.addIssue({ code: "custom", message: error });
  });
}

/** Contraseña que se compara (login, contraseña actual): solo se acota el tamaño. */
export const presentedPasswordSchema = z.string().min(1).max(1024);
