// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { NextFunction, Request, Response } from "express";
import { ITokenService } from "../../../application/ports/services/security";
import { IUserRepository } from "../../../application/ports/repositories/user-repository";
import { UnauthorizedError } from "../../../domain/errors/domain-error";
import { isSessionStillValid } from "../../../application/services/session-tokens";
import { AuthSessionService } from "../../../application/services/auth-sessions";

/**
 * Middleware para extraer, verificar e inyectar el contexto de seguridad del token JWT en la petición.
 * Sostiene los claims userId, userRole y adminId en req.
 *
 * AZ-054: además de validar la firma/expiración del JWT, confirma contra la base de datos que la
 * cuenta sigue existiendo y no está bloqueada — sin esto, bloquear/eliminar un usuario no cortaba
 * el acceso hasta que su token expirara solo (hasta 1 año en sesiones TV/Kiosko).
 *
 * QA-004: rechaza tokens emitidos antes del último cambio de contraseña (`tokenVersion`).
 * QA-041: además exige que la sesión del token siga abierta.
 * QA-018: rol, adminId y permisos se toman de la cuenta recién leída de la BD, no de los claims del
 * token — recortarle permisos a un Viewer aplica en su siguiente request, no cuando expire el token.
 */
export function makeAuthGuard(tokens: ITokenService, users: IUserRepository, sessions: AuthSessionService) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith("Bearer ")) {
      return next(new UnauthorizedError("Falta token / inválido / expirado"));
    }
    const token = header.slice("Bearer ".length);
    try {
      const { userId, tokenVersion, sessionId } = tokens.verify(token, "access");
      const user = await users.findById(userId);
      if (!isSessionStillValid(user, tokenVersion)) {
        return next(new UnauthorizedError("Sesión inválida: cuenta bloqueada, eliminada o contraseña cambiada"));
      }
      // QA-041: el access token muere con su sesión (logout, cierre de todas las sesiones, reuso
      // del refresh). Un token sin sesión es previo a QA-041: el cliente renueva y obtiene una.
      if (!(await sessions.isActive(sessionId, user.id))) {
        return next(new UnauthorizedError("La sesión fue cerrada"));
      }
      req.userId = user.id;
      req.userRole = user.role;
      req.adminId = user.adminId ?? user.id; // Si no tiene adminId, el owner es sí mismo
      req.permissions = user.permissions ?? [];
      next();
    } catch (error) {
      next(error);
    }
  };
}
