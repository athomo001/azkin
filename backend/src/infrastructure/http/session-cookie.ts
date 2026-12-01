// Azkin — Autor: Athan Espinoza (GitHub: athomo001)
import { Request, Response } from "express";
import { AuthOutput } from "../../application/dtos/auth-output";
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
    secure: req.secure || req.headers["x-forwarded-proto"] === "https",
    sameSite: "lax",
    path: REFRESH_COOKIE_PATH,
    // TV/Kiosko: la cookie vive lo mismo que su refresh token (1 año), no 7 días (QA-018).
    maxAge: (result.user.isTvSessionEnabled ? TV_SESSION_EXPIRES_IN_SECONDS : REFRESH_TOKEN_EXPIRES_IN_SECONDS) * 1000,
  });
  res.status(status).json({ token: result.token, user: result.user });
}
