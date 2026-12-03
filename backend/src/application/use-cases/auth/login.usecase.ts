// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IUserRepository } from "../../ports/repositories/user-repository";
import { IPasswordHasher } from "../../ports/services/security";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { AccountBlockedError, InvalidCredentialsError } from "../../../domain/errors/domain-error";
import { AuthOutput, toUserOutput } from "../../dtos/auth-output";
import { AuthSessionService, SessionMeta } from "../../services/auth-sessions";
import { AttemptThrottle, throttleKey } from "../../services/attempt-throttle";
import { boundIdentifier, maskUnknownIdentifier } from "../../services/attempted-identifier";

export interface LoginInput {
  identifier: string;
  password: string;
  meta?: SessionMeta;
}

/**
 * Caso de uso para autenticar un usuario en el sistema.
 * Valida credenciales de Admins y Viewers de forma centralizada sin revelar la existencia de correos.
 */
export class LoginUseCase {
  constructor(
    private readonly users: IUserRepository,
    private readonly hasher: IPasswordHasher,
    private readonly sessions: AuthSessionService,
    private readonly auditLog: IAuditLogRepository,
    private readonly throttle: AttemptThrottle,
  ) {}

  /** Hash de una contraseña ficticia, generado una vez con el mismo costo que los reales. */
  private dummyHash: Promise<string> | null = null;

  async execute(input: LoginInput): Promise<AuthOutput> {
    const user = await this.users.findByIdentifier(input.identifier);
    // Límite por cuenta (QA-046), además del límite por IP de la ruta. Un identificador que no
    // existe se limita igual, para que la respuesta no revele si la cuenta existe.
    const attemptKey = user ? throttleKey("login-user", user.id) : throttleKey("login-identifier", input.identifier);
    await this.throttle.consume(attemptKey);

    // Mensaje genérico: no revela si el identificador existe (anti-enumeración).
    if (!user) {
      // QA-028: se compara igual contra un hash ficticio para que la respuesta tarde lo mismo que
      // con una cuenta existente — sin esto, el tiempo de respuesta revelaba si la cuenta existe.
      this.dummyHash ??= this.hasher.hash("azkin-timing-equalizer-not-a-password");
      await this.hasher.compare(input.password, await this.dummyHash);
      await this.auditLog.record({
        actorId: null,
        action: "LOGIN_FAILED",
        targetType: "user",
        metadata: { attemptedIdentifier: maskUnknownIdentifier(input.identifier), reason: "unknown_identifier" },
      });
      throw new InvalidCredentialsError();
    }

    const matches = await this.hasher.compare(input.password, user.passwordHash);
    if (!matches) {
      await this.auditLog.record({
        actorId: user.id,
        action: "LOGIN_FAILED",
        targetType: "user",
        targetIds: [user.id],
        metadata: { attemptedIdentifier: boundIdentifier(input.identifier), reason: "wrong_password" },
      });
      throw new InvalidCredentialsError();
    }

    await this.throttle.reset(attemptKey);

    // Se verifica después de confirmar la contraseña: evita revelar el estado de bloqueo
    // a alguien que aún no demostró conocer la contraseña correcta (anti-enumeración).
    if (user.isBlocked) {
      await this.auditLog.record({
        actorId: user.id,
        action: "LOGIN_BLOCKED",
        targetType: "user",
        targetIds: [user.id],
        metadata: { attemptedIdentifier: boundIdentifier(input.identifier) },
      });
      throw new AccountBlockedError();
    }

    const { token, refreshToken } = await this.sessions.start(user, input.meta);

    await this.auditLog.record({
      actorId: user.id,
      action: "LOGIN_SUCCESS",
      targetType: "user",
      targetIds: [user.id],
    });

    return { token, refreshToken, user: toUserOutput(user) };
  }
}
