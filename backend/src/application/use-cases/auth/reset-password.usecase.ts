// Azkin — Autor: Athan Espinoza (GitHub: athomo001)
import crypto from "crypto";
import { IUserRepository } from "../../ports/repositories/user-repository";
import { IPasswordHasher } from "../../ports/services/security";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { ValidationError } from "../../../domain/errors/domain-error";
import { assertPasswordPolicy } from "../../services/password-policy";

export interface ResetPasswordInput {
  token: string;
  newPassword: string;
}

const INVALID_LINK_MESSAGE = "El enlace de recuperación es inválido o ha expirado";

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/**
 * Caso de uso para completar la recuperación de contraseña con un token válido y vigente.
 */
export class ResetPasswordUseCase {
  constructor(
    private readonly users: IUserRepository,
    private readonly hasher: IPasswordHasher,
    private readonly auditLog: IAuditLogRepository,
  ) {}

  async execute(input: ResetPasswordInput): Promise<void> {
    const tokenHash = hashToken(input.token);
    // La política depende del rol (QA-050). Se valida antes de consumir el token: una contraseña
    // rechazada no debe gastar el enlace.
    const role = await this.users.findRoleByValidResetToken(tokenHash);
    if (!role) {
      throw new ValidationError(INVALID_LINK_MESSAGE);
    }
    assertPasswordPolicy(input.newPassword, role === "admin" ? "admin" : "viewer");

    const user = await this.users.consumePasswordResetToken(tokenHash);
    if (!user) {
      throw new ValidationError(INVALID_LINK_MESSAGE);
    }

    const passwordHash = await this.hasher.hash(input.newPassword);
    await this.users.changePassword(user.id, passwordHash);

    await this.auditLog.record({
      actorId: user.id,
      action: "PASSWORD_RESET_COMPLETED",
      targetType: "user",
      targetIds: [user.id],
    });
  }
}
