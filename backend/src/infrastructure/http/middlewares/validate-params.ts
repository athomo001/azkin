// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { NextFunction, Request, Response, Router } from "express";
import { ValidationError } from "../../../domain/errors/domain-error";
import { objectIdSchema } from "../schemas/common.schema";

/**
 * Exige que `:id` sea un ObjectId en todas las rutas del router. Un id mal formado se rechaza en
 * el borde con 400, en lugar de llegar a la base de datos.
 */
export function requireObjectIdParam(router: Router, name = "id"): void {
  router.param(name, (_req: Request, _res: Response, next: NextFunction, value: string) => {
    if (!objectIdSchema.safeParse(value).success) {
      return next(new ValidationError(`El parámetro "${name}" no es un identificador válido`));
    }
    next();
  });
}
