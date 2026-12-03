// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Request, Response } from "express";
import { AuthOutput } from "../../application/dtos/auth-output";
import { SessionMeta } from "../../application/services/auth-sessions";
import {
  REFRESH_TOKEN_EXPIRES_IN_SECONDS,
  TV_SESSION_EXPIRES_IN_SECONDS,
} from "../../application/services/session-tokens";

export const REFRESH_COOKIE_NAME = "refreshToken";
export const REFRESH_COOKIE_PATH = "/api/v1/auth";

/**
 * Persiste el refresh token como cookie HttpOnly y devuelve solo `{ token, user }` al cliente.
 * Compartido por /auth (login, registro, refresh) y por el cambio de la propia contraseña (QA-004),
 * que reemite la sesión actual después de invalidar todas las demás.
 */
export function respondWithSession(req: Request, res: Response, status: number, result: AuthOutput): void {
  res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, {
    httpOnly: true,
    // req.secure ya respeta X-Forwarded-Proto del proxy de confianza (trust proxy); leer el header
    // crudo permitía que un cliente lo falsificara.
    secure: req.secure,
    sameSite: "lax",
    path: REFRESH_COOKIE_PATH,
    // TV/Kiosko: la cookie vive lo mismo que su refresh token (1 año), no 7 días (QA-018).
    maxAge: (result.user.isTvSessionEnabled ? TV_SESSION_EXPIRES_IN_SECONDS : REFRESH_TOKEN_EXPIRES_IN_SECONDS) * 1000,
  });
  res.status(status).json({ token: result.token, user: result.user });
}

/** Datos del dispositivo que se guardan con la sesión (QA-041). */
export function sessionMeta(req: Request): SessionMeta {
  return { userAgent: req.get("user-agent") ?? null, ip: req.ip ?? null };
}

/** Access token del header Authorization, si viene. */
export function bearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  return header?.startsWith("Bearer ") ? header.slice("Bearer ".length) : undefined;
}
