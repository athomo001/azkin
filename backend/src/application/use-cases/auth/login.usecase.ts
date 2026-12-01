// Azkin — Autor: Athan Espinoza (GitHub: athomo001)
import { IUserRepository } from "../../ports/repositories/user-repository";
import { IPasswordHasher, ITokenService } from "../../ports/services/security";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { AccountBlockedError, InvalidCredentialsError } from "../../../domain/errors/domain-error";
import { AuthOutput } from "../../dtos/auth-output";
import { issueSessionTokens } from "../../services/session-tokens";

export interface LoginInput {
  identifier: string;
  password: string;
}

/**
 * Caso de uso para autenticar un usuario en el sistema.
 * Valida credenciales de Admins y Viewers de forma centralizada sin revelar la existencia de correos.
 */
export class LoginUseCase {
  constructor(
    private readonly users: IUserRepository,
    private readonly hasher: IPasswordHasher,
    private readonly tokens: ITokenService,
    private readonly auditLog: IAuditLogRepository,
  ) {}

  /** Hash de una contraseña ficticia, generado una vez con el mismo costo que los reales. */
  private dummyHash: Promise<string> | null = null;

  async execute(input: LoginInput): Promise<AuthOutput> {
    const user = await this.users.findByIdentifier(input.identifier);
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
        metadata: { attemptedIdentifier: input.identifier, reason: "unknown_identifier" },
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
        metadata: { attemptedIdentifier: input.identifier, reason: "wrong_password" },
      });
      throw new InvalidCredentialsError();
    }

    // Se verifica después de confirmar la contraseña: evita revelar el estado de bloqueo
    // a alguien que aún no demostró conocer la contraseña correcta (anti-enumeración).
    if (user.isBlocked) {
      await this.auditLog.record({
        actorId: user.id,
        action: "LOGIN_BLOCKED",
        targetType: "user",
        targetIds: [user.id],
        metadata: { attemptedIdentifier: input.identifier },
      });
      throw new AccountBlockedError();
    }

    // Sesiones TV/Kiosko: refresh de 1 año, access token normal (QA-018) — ver session-tokens.ts.
    const { token, refreshToken } = issueSessionTokens(this.tokens, user);

    await this.auditLog.record({
      actorId: user.id,
      action: "LOGIN_SUCCESS",
      targetType: "user",
      targetIds: [user.id],
    });

    return {
      token,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        role: user.role,
        adminId: user.adminId,
        permissions: user.permissions,
        isTvSessionEnabled: user.isTvSessionEnabled ?? false,
        preferences: {
          themeMode: user.preferences?.themeMode ?? null,
        },
      },
    };
  }
}
