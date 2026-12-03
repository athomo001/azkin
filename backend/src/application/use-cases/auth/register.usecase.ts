// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IUserRepository } from "../../ports/repositories/user-repository";
import { IPasswordHasher } from "../../ports/services/security";
import { EmailTakenError, ForbiddenError } from "../../../domain/errors/domain-error";
import { AuthOutput, toUserOutput } from "../../dtos/auth-output";
import { AuthSessionService, SessionMeta } from "../../services/auth-sessions";

export interface RegisterInput {
  email: string;
  password: string;
  meta?: SessionMeta;
}

/**
 * Caso de uso para registrar el primer usuario administrador (Admin) del sistema (auto-bootstrap).
 * Una vez que existe al menos un admin, este endpoint queda deshabilitado: las altas
 * posteriores de admins/viewers se hacen desde la gestión de usuarios de un admin autenticado,
 * o mediante el seeder de arranque (AZKIN_FIRST_ADMIN_*).
 */
export class RegisterUseCase {
  constructor(
    private readonly users: IUserRepository,
    private readonly hasher: IPasswordHasher,
    private readonly sessions: AuthSessionService,
  ) {}

  async execute(input: RegisterInput): Promise<AuthOutput> {
    const adminCount = await this.users.countAdmins();
    if (adminCount > 0) {
      throw new ForbiddenError("El registro público está deshabilitado: ya existe un administrador configurado");
    }

    const existing = await this.users.findByEmail(input.email);
    if (existing) {
      throw new EmailTakenError();
    }

    const passwordHash = await this.hasher.hash(input.password);
    const user = await this.users.create({ email: input.email, passwordHash });

    // QA-042: dos registros simultáneos pasan ambos el conteo de arriba. Se resuelve después de
    // crear: queda el admin más antiguo (menor id) y el resto se borra antes de emitir sesión.
    const admins = await this.users.findAllAdmins();
    const first = admins.reduce<string | null>((min, admin) => (min === null || admin.id < min ? admin.id : min), null);
    if (first !== user.id) {
      await this.users.deleteAdmin(user.id);
      throw new ForbiddenError("El registro público está deshabilitado: ya existe un administrador configurado");
    }

    const { token, refreshToken } = await this.sessions.start(user, input.meta);

    return { token, refreshToken, user: toUserOutput(user) };
  }
}
