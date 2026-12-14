// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IMonitorRepository } from "../../ports/repositories/monitor-repository";
import { IBackupRepository } from "../../ports/repositories/backup-repository";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { INotificationRepository } from "../../ports/repositories/notification-repository";
import { IUserRepository } from "../../ports/repositories/user-repository";
import { BackupStrategy, IBackup, IBackupAdmin, IBackupViewer } from "../../../domain/entities/backup";
import { IMonitorComponentRepository } from "../../ports/repositories/monitor-component-repository";
import { IVulnerabilitySettingsRepository } from "../../ports/repositories/vulnerability-settings-repository";
import { exportVulnerabilities } from "../../services/vulnerability-backup";

/** Repositorios de las alertas de CVE, para la sección `vulnerabilities` del respaldo. */
export interface BackupVulnerabilityRepos {
  settings: IVulnerabilitySettingsRepository;
  components: IMonitorComponentRepository;
}

export interface CreateBackupInput {
  userId: string;
  strategy: BackupStrategy;
}

export interface CreateBackupOutput {
  backup: IBackup;
  deletedCount: number;
}

/**
 * Caso de uso para generar un respaldo COMPLETO y atómico de la instancia: monitores, canales de
 * notificación y cuentas (admins/viewers, con `passwordHash`) — todo en un mismo snapshot, para
 * que restaurarlo no deje la instancia a medias (sin usuarios ni canales).
 * En modo "replace", borra atómicamente los respaldos previos del usuario antes de insertar el nuevo.
 */
export class CreateBackupUseCase {
  constructor(
    private readonly monitors: IMonitorRepository,
    private readonly backups: IBackupRepository,
    private readonly auditLog: IAuditLogRepository,
    private readonly notifications: INotificationRepository,
    private readonly users: IUserRepository,
    private readonly vulnerabilities?: BackupVulnerabilityRepos,
  ) {}

  async execute(input: CreateBackupInput): Promise<CreateBackupOutput> {
    const monitorList = await this.monitors.findAll();
    const mappedMonitors = monitorList.map((m) => {
      // El modo debug (y sus trazas) no forman parte del respaldo.
      const { id, userId: _userId, createdAt, updatedAt, debugMode: _d, debugUntil: _du, debugStartedBy: _ds, ...rest } = m;
      return rest;
    });

    const notificationList = await this.notifications.findAll();
    const mappedNotifications = notificationList.map((n) => {
      const { id, userId: _userId, createdAt, updatedAt, ...rest } = n;
      return rest;
    });

    const monitorById = new Map(monitorList.map((m) => [m.id, m]));
    const [adminList, viewerList] = await Promise.all([
      this.users.findAllAdmins(),
      this.users.findAllViewersGlobal(),
    ]);
    const adminIdentifierById = new Map(adminList.map((a) => [a.id, a.email ?? a.username ?? ""]));

    const mappedAdmins: IBackupAdmin[] = adminList.map((a) => ({
      email: a.email ?? "",
      username: a.username,
      passwordHash: a.passwordHash,
      isBlocked: a.isBlocked,
      preferences: a.preferences,
    }));

    const mappedViewers: IBackupViewer[] = viewerList.map((v) => ({
      email: v.email,
      username: v.username,
      passwordHash: v.passwordHash,
      adminIdentifier: (v.adminId && adminIdentifierById.get(v.adminId)) || "",
      permissions: v.permissions.map((p) => {
        if (p.type !== "monitor" || !p.value) return p;
        const monitor = monitorById.get(p.value);
        return monitor ? { ...p, monitorName: monitor.name, monitorTarget: monitor.target } : p;
      }),
      isTvSessionEnabled: v.isTvSessionEnabled,
    }));

    let deletedCount = 0;
    if (input.strategy === "replace") {
      deletedCount = await this.backups.deleteAll();
    }

    const backup = await this.backups.create({
      userId: input.userId,
      strategy: input.strategy,
      payload: {
        version: "2.0",
        exportedAt: new Date().toISOString(),
        monitors: mappedMonitors,
        notifications: mappedNotifications,
        admins: mappedAdmins,
        viewers: mappedViewers,
        ...(this.vulnerabilities
          ? { vulnerabilities: await exportVulnerabilities(this.vulnerabilities.settings, this.vulnerabilities.components, monitorList) }
          : {}),
      },
    });

    // Se mantiene el nombre histórico "BACKUP_REPLACE" para el modo "replace" (ya existía antes
    // de auditar el modo "accumulate", que ahora también queda registrado como "BACKUP_CREATE").
    await this.auditLog.record({
      actorId: input.userId,
      action: input.strategy === "replace" ? "BACKUP_REPLACE" : "BACKUP_CREATE",
      targetType: "backup",
      targetIds: [backup.id],
      metadata: input.strategy === "replace" ? { deletedCount } : undefined,
    });

    return { backup, deletedCount };
  }
}
