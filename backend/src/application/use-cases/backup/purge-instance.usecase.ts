// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IUserRepository } from "../../ports/repositories/user-repository";
import { IMonitorRepository } from "../../ports/repositories/monitor-repository";
import { INotificationRepository } from "../../ports/repositories/notification-repository";
import { IApiKeyRepository } from "../../ports/repositories/api-key-repository";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { IBackupRepository } from "../../ports/repositories/backup-repository";
import { IScheduler } from "../../ports/services/scheduler";
import { IPasswordHasher } from "../../ports/services/security";
import { NotFoundError, UnauthorizedError, ValidationError } from "../../../domain/errors/domain-error";

export interface PurgeInstanceInput {
  firstAdminEmail?: string;
  firstAdminName?: string;
  /** QA-021: Admin que ejecuta la purga y su contraseña actual (reautenticación obligatoria). */
  actorId: string;
  currentPassword: string;
  /** IP de origen, para el registro de auditoría posterior a la purga. */
  ip?: string;
}

export interface PurgeInstanceOutput {
  keptAdminId: string;
  keptAdminIdentifier: string;
  deletedAdmins: number;
  deletedViewers: number;
  deletedMonitors: number;
  deletedNotifications: number;
  deletedApiKeys: number;
  deletedAuditLogs: number;
  deletedBackups: number;
}

/**
 * Caso de uso para "Purgar instancia": borra TODO (monitores, canales de notificación, API keys,
 * historial de auditoría, respaldos guardados, y todas las demás cuentas admin/viewer) dejando
 * únicamente al admin sembrado por AZKIN_FIRST_ADMIN_EMAIL/AZKIN_FIRST_ADMIN_NAME del
 * .env actual — la instancia queda como recién instalada salvo por esa cuenta.
 *
 * QA-021: exige la contraseña actual de quien la ejecuta (una sesión robada o un equipo desatendido
 * no alcanza para vaciar la instancia) y, DESPUÉS de vaciar el historial, deja un único registro
 * `INSTANCE_PURGED` con el actor, la IP y lo borrado — antes no quedaba ningún rastro de quién lo hizo.
 *
 * Irreversible: no crea un respaldo de seguridad antes de purgar (si existiera uno reciente,
 * también se borra). La UI debe exigir una confirmación explícita e inequívoca antes de invocarlo.
 */
export class PurgeInstanceUseCase {
  constructor(
    private readonly users: IUserRepository,
    private readonly monitors: IMonitorRepository,
    private readonly notifications: INotificationRepository,
    private readonly apiKeys: IApiKeyRepository,
    private readonly auditLog: IAuditLogRepository,
    private readonly backups: IBackupRepository,
    private readonly scheduler: IScheduler,
    private readonly hasher: IPasswordHasher,
  ) {}

  async execute(input: PurgeInstanceInput): Promise<PurgeInstanceOutput> {
    const actor = await this.users.findById(input.actorId);
    if (!actor || actor.role !== "admin") {
      throw new UnauthorizedError("Solo un Admin puede purgar la instancia");
    }
    if (typeof input.currentPassword !== "string" || input.currentPassword.length === 0) {
      throw new ValidationError("Debes indicar tu contraseña actual para purgar la instancia");
    }
    if (!(await this.hasher.compare(input.currentPassword, actor.passwordHash))) {
      // 400 y no 401: el interceptor del frontend trata todo 401 como sesión vencida (renueva,
      // reintenta y, si vuelve a fallar, manda al login) — una contraseña mal tipeada no debe cerrar la sesión.
      throw new ValidationError("La contraseña actual no es correcta");
    }

    const identifier = input.firstAdminEmail ?? input.firstAdminName;
    if (!identifier) {
      throw new ValidationError(
        "No hay AZKIN_FIRST_ADMIN_EMAIL ni AZKIN_FIRST_ADMIN_NAME configurado en el .env — no es posible determinar qué admin conservar.",
      );
    }

    const keepAdmin = await this.users.findByIdentifier(identifier);
    if (!keepAdmin || keepAdmin.role !== "admin") {
      throw new NotFoundError(
        `No existe ningún admin que coincida con '${identifier}' (AZKIN_FIRST_ADMIN_EMAIL/NAME) — purga cancelada para no dejar la instancia sin administradores.`,
      );
    }

    const activeMonitors = await this.monitors.findAllActive();
    for (const monitor of activeMonitors) this.scheduler.unschedule(monitor.id);

    const deletedMonitors = await this.monitors.deleteAll();
    const deletedNotifications = await this.notifications.deleteAll();
    const deletedApiKeys = await this.apiKeys.deleteAll();
    const deletedAuditLogs = await this.auditLog.deleteAll();
    const deletedBackups = await this.backups.deleteAll();
    const { deletedAdmins, deletedViewers } = await this.users.deleteAllUsersExcept(keepAdmin.id);

    const summary = {
      deletedAdmins,
      deletedViewers,
      deletedMonitors,
      deletedNotifications,
      deletedApiKeys,
      deletedAuditLogs,
      deletedBackups,
    };
    await this.auditLog.record({
      actorId: actor.id,
      action: "INSTANCE_PURGED",
      targetType: "system",
      metadata: {
        actorIdentifier: actor.email ?? actor.username ?? actor.id,
        ip: input.ip ?? null,
        keptAdminIdentifier: identifier,
        ...summary,
      },
    });

    return {
      keptAdminId: keepAdmin.id,
      keptAdminIdentifier: identifier,
      deletedAdmins,
      deletedViewers,
      deletedMonitors,
      deletedNotifications,
      deletedApiKeys,
      deletedAuditLogs,
      deletedBackups,
    };
  }
}
