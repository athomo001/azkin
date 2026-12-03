// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IUserRepository } from "../../ports/repositories/user-repository";
import { IPasswordHasher } from "../../ports/services/security";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { EmailTakenError } from "../../../domain/errors/domain-error";
import { IUser } from "../../../domain/entities/user";

export interface CreateViewerInput {
  adminId: string; // ID del administrador propietario
  username: string;
  email?: string;
  password: string;
  permissions?: IUser["permissions"];
  isTvSessionEnabled?: boolean;
}

/**
 * Caso de uso para que un Administrador cree un nuevo Viewer en el sistema,
 * asignándole credenciales y privilegios de lectura granulares.
 */
export class CreateViewerUseCase {
  constructor(
    private readonly users: IUserRepository,
    private readonly hasher: IPasswordHasher,
    private readonly auditLog: IAuditLogRepository,
  ) {}

  async execute(input: CreateViewerInput): Promise<IUser> {
    if (input.email?.trim()) {
      const existingEmail = await this.users.findByIdentifier(input.email);
      if (existingEmail) {
        throw new EmailTakenError("El correo electrónico ya está registrado");
      }
    }

    const existingUser = await this.users.findByIdentifier(input.username);
    if (existingUser) {
      throw new EmailTakenError("El nombre de usuario ya está registrado");
    }

    const passwordHash = await this.hasher.hash(input.password);
    const viewer = await this.users.createViewer({
      username: input.username,
      email: input.email?.trim() ? input.email : undefined,
      passwordHash,
      role: "viewer",
      adminId: input.adminId,
      permissions: input.permissions ?? [],
      isTvSessionEnabled: input.isTvSessionEnabled ?? false,
    });

    await this.auditLog.record({
      actorId: input.adminId,
      action: "VIEWER_CREATE",
      targetType: "user",
      targetIds: [viewer.id],
      metadata: { username: viewer.username, email: viewer.email },
    });

    return viewer;
  }
}
