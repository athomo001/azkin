// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IUserRepository } from "../../ports/repositories/user-repository";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { AuthSessionService } from "../../services/auth-sessions";
import { IUser } from "../../../domain/entities/user";
import { EmailTakenError, NotFoundError, ValidationError } from "../../../domain/errors/domain-error";

export interface PromoteViewerToAdminInput {
  actorId: string;
  id: string;
  email?: string;
}

/**
 * Convierte un Viewer propiedad del Admin actor en cuenta Administrador global:
 * borra permisos granulares/TV, exige un correo único e invalida sus sesiones previas de Viewer.
 */
export class PromoteViewerToAdminUseCase {
  constructor(
    private readonly users: IUserRepository,
    private readonly auditLog: IAuditLogRepository,
    private readonly sessions?: Pick<AuthSessionService, "endAll">,
  ) {}

  async execute(input: PromoteViewerToAdminInput): Promise<IUser> {
    const viewer = await this.users.findViewerById(input.actorId, input.id);
    if (!viewer) {
      throw new NotFoundError("Viewer no encontrado");
    }

    const targetEmail = (input.email ?? viewer.email ?? "").trim().toLowerCase();
    if (!targetEmail) {
      throw new ValidationError("Para convertir un viewer en administrador debes indicar un correo electrónico");
    }

    if (targetEmail !== (viewer.email ?? "").toLowerCase()) {
      const existing = await this.users.findByEmail(targetEmail);
      if (existing && existing.id !== viewer.id) {
        throw new EmailTakenError();
      }
    }

    const promoted = await this.users.promoteViewerToAdmin(input.actorId, input.id, targetEmail);
    if (!promoted) {
      throw new NotFoundError("Viewer no encontrado");
    }

    if (this.sessions) {
      await this.sessions.endAll(promoted.id);
    }

    await this.auditLog.record({
      actorId: input.actorId,
      action: "VIEWER_PROMOTE_ADMIN",
      targetType: "user",
      targetIds: [promoted.id],
      metadata: { email: promoted.email, username: promoted.username },
    });

    return promoted;
  }
}
