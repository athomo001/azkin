// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import jwt from "jsonwebtoken";
import { ITokenService, TokenClaims, TokenType, VerifiedToken } from "../../application/ports/services/security";
import { UnauthorizedError } from "../../domain/errors/domain-error";
import { IUserPermission } from "../../domain/entities/user";

interface AzkinJwtPayload extends jwt.JwtPayload {
  adminId?: string;
  permissions?: IUserPermission[];
  typ?: TokenType;
  tv?: number;
  sid?: string;
}

const JWT_ALGORITHM = "HS256" as const;

export class JwtTokenService implements ITokenService {
  constructor(
    private readonly secret: string,
    private readonly expiresInSeconds: number,
  ) {}

  sign(claims: TokenClaims): string {
    const payload = {
      sub: claims.userId,
      role: claims.role,
      adminId: claims.adminId,
      permissions: claims.permissions,
      typ: claims.type,
      tv: claims.tokenVersion ?? 0,
      ...(claims.sessionId ? { sid: claims.sessionId } : {}),
    };
    return jwt.sign(payload, this.secret, {
      expiresIn: claims.expiresInSeconds ?? this.expiresInSeconds,
      algorithm: JWT_ALGORITHM,
      ...(claims.jti ? { jwtid: claims.jti } : {}),
    });
  }

  verify(
    token: string,
    expectedType?: TokenType,
  ): VerifiedToken {
    try {
      const payload = jwt.verify(token, this.secret, { algorithms: [JWT_ALGORITHM] }) as AzkinJwtPayload;
      if (!payload.sub || typeof payload.sub !== "string" || !payload.role || typeof payload.role !== "string") {
        throw new UnauthorizedError("Token no válido o corrupto");
      }
      if (expectedType && payload.typ !== expectedType) {
        throw new UnauthorizedError("Tipo de token no válido para esta operación");
      }
      return {
        userId: payload.sub,
        role: payload.role,
        adminId: payload.adminId,
        permissions: payload.permissions,
        tokenVersion: typeof payload.tv === "number" ? payload.tv : 0,
        sessionId: typeof payload.sid === "string" ? payload.sid : undefined,
        jti: typeof payload.jti === "string" ? payload.jti : undefined,
      };
    } catch (error) {
      if (error instanceof UnauthorizedError) throw error;
      throw new UnauthorizedError("Token inválido o expirado");
    }
  }
}
