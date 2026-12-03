// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IUserPermission } from "../../../domain/entities/user";

/** Distingue un token de acceso (corta vida, autoriza requests normales) de uno de refresco
 * (larga vida, solo sirve para pedir un access token nuevo) — evita que uno se use en lugar del
 * otro si se filtra. */
export type TokenType = "access" | "refresh";

export interface TokenClaims {
  userId: string;
  role: string;
  type: TokenType;
  adminId?: string;
  permissions?: IUserPermission[];
  /** Sobrescribe la duración por defecto (AZKIN_JWT_EXPIRES_IN). */
  expiresInSeconds?: number;
  /** Versión de credenciales del usuario (IUser.tokenVersion) al momento de emitir. */
  tokenVersion?: number;
  /** Sesión a la que pertenece el token (access y refresh). */
  sessionId?: string;
  /** Identificador único del refresh token, para rotación y detección de reuso. */
  jti?: string;
}

export interface ITokenService {
  sign(claims: TokenClaims): string;
  /** Si se pasa `expectedType`, rechaza el token cuando su claim `typ` no coincide. */
  verify(token: string, expectedType?: TokenType): VerifiedToken;
}

export interface VerifiedToken {
  userId: string;
  role: string;
  adminId?: string;
  permissions?: IUserPermission[];
  /** Versión de credenciales con la que se emitió el token (0 en tokens emitidos antes de que existiera). */
  tokenVersion: number;
  /** Ausente en tokens emitidos antes de las sesiones en base de datos. */
  sessionId?: string;
  jti?: string;
}

export interface IPasswordHasher {
  hash(plain: string): Promise<string>;
  compare(plain: string, hash: string): Promise<boolean>;
}
