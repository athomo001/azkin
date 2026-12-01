// Azkin — Autor: Athan Espinoza (GitHub: athomo001)
import { IUser } from "../../domain/entities/user";
import { ITokenService } from "../ports/services/security";

/** Expiración del refresh token (7 días), acorde a spec/04-contratos-api.md §1.1. */
export const REFRESH_TOKEN_EXPIRES_IN_SECONDS = 7 * 24 * 60 * 60;

/**
 * Expiración del refresh token de las sesiones TV/Kiosko (1 año): esas pantallas no tienen teclado y
 * volver a iniciar sesión es incómodo. QA-018: solo el REFRESH dura 1 año; el access token usa la
 * duración normal (AZKIN_JWT_EXPIRES_IN), así la sesión se renueva sola y cada renovación vuelve a
 * leer rol/permisos/bloqueo desde la BD.
 */
export const TV_SESSION_EXPIRES_IN_SECONDS = 365 * 24 * 60 * 60;

/**
 * Emite el par access + refresh para una cuenta, con los claims actuales de la BD y su
 * `tokenVersion` (QA-004). Único punto de emisión para login, registro y refresh.
 */
export function issueSessionTokens(tokens: ITokenService, user: IUser): { token: string; refreshToken: string } {
  const tokenVersion = user.tokenVersion ?? 0;
  const token = tokens.sign(user.id, user.role, "access", user.adminId, user.permissions, undefined, tokenVersion);
  const refreshToken = tokens.sign(
    user.id,
    user.role,
    "refresh",
    user.adminId,
    user.permissions,
    user.isTvSessionEnabled ? TV_SESSION_EXPIRES_IN_SECONDS : REFRESH_TOKEN_EXPIRES_IN_SECONDS,
    tokenVersion,
  );
  return { token, refreshToken };
}

/**
 * Una sesión sigue siendo válida si la cuenta existe, no está bloqueada (AZ-054) y el token se
 * emitió con la versión de credenciales vigente (QA-004: cambiar la contraseña la incrementa).
 */
export function isSessionStillValid(user: IUser | null, tokenVersion: number | undefined): user is IUser {
  return !!user && !user.isBlocked && (user.tokenVersion ?? 0) === (tokenVersion ?? 0);
}
