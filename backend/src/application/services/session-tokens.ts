// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IUser } from "../../domain/entities/user";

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
 * Una sesión sigue siendo válida si la cuenta existe, no está bloqueada (AZ-054) y el token se
 * emitió con la versión de credenciales vigente (QA-004: cambiar la contraseña la incrementa).
 */
export function isSessionStillValid(user: IUser | null, tokenVersion: number | undefined): user is IUser {
  return !!user && !user.isBlocked && (user.tokenVersion ?? 0) === (tokenVersion ?? 0);
}
