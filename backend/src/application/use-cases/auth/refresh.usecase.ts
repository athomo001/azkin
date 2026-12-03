// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IUserRepository } from "../../ports/repositories/user-repository";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { ITokenService, VerifiedToken } from "../../ports/services/security";
import { AccountBlockedError, UnauthorizedError } from "../../../domain/errors/domain-error";
import { AuthOutput, toUserOutput } from "../../dtos/auth-output";
import { isSessionStillValid } from "../../services/session-tokens";
import { AuthSessionService, SessionMeta } from "../../services/auth-sessions";

export interface RefreshInput {
  token: string;
  meta?: SessionMeta;
}

/**
 * Renueva la sesión a partir del refresh token (QA-041). Cada renovación rota el token: si llega
 * uno ya reemplazado (fuera del margen de pestañas simultáneas), se asume robado, se revoca la
 * sesión y queda registrado en la auditoría.
 */
export class RefreshUseCase {
  constructor(
    private readonly users: IUserRepository,
    private readonly tokens: ITokenService,
    private readonly sessions: AuthSessionService,
    private readonly auditLog: IAuditLogRepository,
  ) {}

  async execute(input: RefreshInput): Promise<AuthOutput> {
    let decoded: VerifiedToken;
    try {
      decoded = this.tokens.verify(input.token, "refresh");
    } catch {
      throw new UnauthorizedError("Falta token / inválido / expirado");
    }

    const user = await this.users.findById(decoded.userId);
    if (!user) throw new UnauthorizedError("Usuario inexistente o eliminado");
    if (user.isBlocked) throw new AccountBlockedError();
    // QA-004: la contraseña cambió (o se cerraron todas las sesiones) después de emitir este token.
    if (!isSessionStillValid(user, decoded.tokenVersion)) {
      throw new UnauthorizedError("La sesión fue cerrada por un cambio de contraseña");
    }

    // Token emitido antes de las sesiones: se canjea una sola vez por una sesión nueva, así las
    // pantallas TV/Kiosko no pierden la sesión al actualizar.
    if (!decoded.sessionId || !decoded.jti) {
      const issued = await this.sessions.startFromLegacy(user, input.token, input.meta);
      if (!issued) {
        await this.recordReuse(user.id, null);
        throw new UnauthorizedError("La sesión fue cerrada");
      }
      return { ...issued, user: toUserOutput(user) };
    }

    const outcome = await this.sessions.renew(user, decoded.sessionId, decoded.jti);
    if (outcome.kind === "renewed") return { ...outcome.session, user: toUserOutput(user) };
    if (outcome.kind === "reused") {
      await this.recordReuse(user.id, decoded.sessionId);
      throw new UnauthorizedError("La sesión se cerró por seguridad: el token de renovación ya se había usado");
    }
    throw new UnauthorizedError("La sesión fue cerrada");
  }

  private async recordReuse(userId: string, sessionId: string | null): Promise<void> {
    await this.auditLog.record({
      actorId: userId,
      action: "REFRESH_TOKEN_REUSE",
      targetType: "user",
      targetIds: [userId],
      metadata: { sessionId, legacyToken: sessionId === null },
    });
  }
}
