// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { z } from "zod";
import { IMonitorRepository, CreateMonitorData } from "../../ports/repositories/monitor-repository";
import { INotificationRepository } from "../../ports/repositories/notification-repository";
import { IUserRepository } from "../../ports/repositories/user-repository";
import { IScheduler } from "../../ports/services/scheduler";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { QuotaExceededError, ValidationError } from "../../../domain/errors/domain-error";
import { ALERT_EVENT_TYPES } from "../../../domain/value-objects/alert-event-type";
import crypto from "crypto";
import { BackupVulnerabilityRepos } from "./create-backup.usecase";
import { importVulnerabilities, VulnerabilityImportResult } from "../../services/vulnerability-backup";
import { applySkipCveTransition, MonitorVulnCleanup } from "../../services/monitor-vuln-cleanup";

export interface ImportBackupInput {
  userId: string;
  monitors?: Omit<CreateMonitorData, "userId" | "pushToken">[];
  notifications?: unknown[];
  admins?: unknown[];
  viewers?: unknown[];
  vulnerabilities?: unknown;
}

export interface ImportSectionResult {
  createdCount: number;
  updatedCount: number;
  /** Cuentas ya existentes cuya contraseña NO se sobrescribió durante el import (ver nota
   * en `importAdmins`) — solo aplica a la sección de admins. */
  passwordsSkipped?: number;
  errors: { index: number; message: string }[];
}

export interface ImportBackupOutput {
  importedCount: number;
  updatedCount: number;
  admins: ImportSectionResult;
  viewers: ImportSectionResult;
  notifications: ImportSectionResult;
  vulnerabilities?: VulnerabilityImportResult;
}

// PasswordHash debe tener forma de hash bcrypt real (el formato que produce
// bcrypt-password-hasher.ts) — sin esto, un backup podía plantar cualquier string arbitrario como
// si fuera el hash de una cuenta nueva.
const BCRYPT_HASH_PATTERN = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;
const passwordHashSchema = z.string().regex(BCRYPT_HASH_PATTERN, "passwordHash debe ser un hash bcrypt válido");

// Acepta tanto el formato actual (`themeMode: string | null`) como el legado (`nyanCatMode:
// boolean`, de respaldos exportados antes de spec/07-modos-tematicos.md) — un backup viejo no
// debe fallar la validación; `nyanCatMode: true` se normaliza a `themeMode: 'nyancat'`.
const backupPreferencesSchema = z.union([
  z.object({ themeMode: z.string().nullable() }),
  z.object({ nyanCatMode: z.boolean() }).transform((v) => ({ themeMode: v.nyanCatMode ? "nyancat" : null })),
]);

const backupAdminSchema = z.object({
  email: z.string().email(),
  username: z.string().min(1).max(100).optional(),
  passwordHash: passwordHashSchema,
  isBlocked: z.boolean().optional(),
  preferences: backupPreferencesSchema.optional(),
});

const backupViewerSchema = z
  .object({
    email: z.string().email().optional(),
    username: z.string().min(1).max(100).optional(),
    passwordHash: passwordHashSchema,
    adminIdentifier: z.string().min(1),
    permissions: z
      .array(
        z.object({
          type: z.enum(["all", "group", "monitor"]),
          value: z.string().optional(),
          monitorName: z.string().optional(),
          monitorTarget: z.string().optional(),
        }),
      )
      .default([]),
    isTvSessionEnabled: z.boolean().optional(),
  })
  .refine((v) => !!(v.email || v.username), { message: "email o username es requerido" });

const backupNotificationSchema = z.object({
  name: z.string().min(1).max(255),
  type: z.enum(["email", "slack", "telegram", "discord", "webhook"]),
  config: z.record(z.string(), z.unknown()).default({}),
  isActive: z.boolean().optional(),
  events: z.union([z.literal("all"), z.array(z.enum(ALERT_EVENT_TYPES))]).optional(),
  templates: z.record(z.string(), z.object({ subject: z.string().optional(), body: z.string() })).optional(),
});

const BACKUP_SECTIONS = ["monitors", "notifications", "admins", "viewers"] as const;

/**
 * Un archivo sin ninguna sección no es un respaldo de Azkin (otro JSON, o el sobre de un respaldo
 * cifrado que llegó sin descifrar). Una sección presente tiene que ser una lista. El respaldo
 * cifrado se valida aquí y no en la ruta: su contenido recién existe después de descifrarlo.
 */
function assertBackupSections(input: ImportBackupInput): void {
  const present = BACKUP_SECTIONS.filter((section) => input[section] !== undefined && input[section] !== null);
  if (present.length === 0) {
    throw new ValidationError("El archivo no es un respaldo de Azkin: no trae monitores, canales ni cuentas");
  }
  for (const section of present) {
    if (!Array.isArray(input[section])) throw new ValidationError(`El respaldo está dañado: «${section}» no es una lista`);
  }
}

/**
 * Caso de uso para restaurar un respaldo COMPLETO (create-backup.usecase.ts): admins/viewers
 * (con passwordHash), canales de notificación y monitores — en ese orden, porque viewers
 * referencian a su admin propietario por email/username (`adminIdentifier`) y los monitores no
 * dependen de ninguno de los anteriores.
 *
 * Acepta también un respaldo v1.0 (solo `monitors`, sin las demás secciones): las secciones
 * ausentes simplemente no se procesan, no se rechaza el archivo completo.
 *
 * Cada sección acumula sus propios errores por fila en vez de abortar el resto del respaldo
 * (mismo criterio que ImportMonitorAssetsUseCase/BulkImportMonitorsFromCsvUseCase) — restaurar
 * una cuenta o canal inválido no debe impedir restaurar todo lo demás.
 */
export class ImportBackupUseCase {
  constructor(
    private readonly monitors: IMonitorRepository,
    private readonly scheduler: IScheduler,
    private readonly notifications: INotificationRepository,
    private readonly users: IUserRepository,
    private readonly auditLog: IAuditLogRepository,
    private readonly vulnerabilities?: BackupVulnerabilityRepos,
    private readonly vulnCleanup?: MonitorVulnCleanup,
  ) {}

  async execute(input: ImportBackupInput): Promise<ImportBackupOutput> {
    assertBackupSections(input);
    const admins = await this.importAdmins(input.admins ?? [], input.userId);
    const notificationsResult = await this.importNotifications(input.notifications ?? [], input.userId);
    const { importedCount, updatedCount, monitorIdByKey } = await this.importMonitors(input);
    // Los viewers se importan después de los monitores para re-enlazar permisos `monitor` al nuevo ID.
    const viewers = await this.importViewers(input.viewers ?? [], admins.identifierToId, monitorIdByKey);
    // Después de los monitores: los componentes se cuelgan de ellos por nombre y objetivo.
    const vulnerabilities =
      this.vulnerabilities && input.vulnerabilities !== undefined && input.vulnerabilities !== null
        ? await importVulnerabilities(
            input.vulnerabilities,
            input.userId,
            this.vulnerabilities.settings,
            this.vulnerabilities.components,
            await this.monitors.findAll(),
          )
        : undefined;

    await this.auditLog.record({
      actorId: input.userId,
      action: "BACKUP_IMPORT",
      targetType: "backup",
      metadata: {
        monitors: { importedCount, updatedCount },
        admins: { createdCount: admins.result.createdCount, updatedCount: admins.result.updatedCount },
        viewers: { createdCount: viewers.createdCount, updatedCount: viewers.updatedCount },
        notifications: { createdCount: notificationsResult.createdCount, updatedCount: notificationsResult.updatedCount },
        ...(vulnerabilities
          ? { vulnerabilities: { createdCount: vulnerabilities.createdCount, updatedCount: vulnerabilities.updatedCount } }
          : {}),
      },
    });

    return {
      importedCount,
      updatedCount,
      admins: admins.result,
      viewers,
      notifications: notificationsResult,
      ...(vulnerabilities ? { vulnerabilities } : {}),
    };
  }

  private async importAdmins(
    rawAdmins: unknown[],
    actingUserId: string,
  ): Promise<{ result: ImportSectionResult; identifierToId: Map<string, string> }> {
    const result: ImportSectionResult = { createdCount: 0, updatedCount: 0, errors: [] };
    const identifierToId = new Map<string, string>();
    const blockedById = new Map<string, boolean>();
    const existing = await this.users.findAllAdmins();
    for (const a of existing) {
      const key = (a.email ?? a.username ?? "").toLowerCase();
      if (key) identifierToId.set(key, a.id);
      blockedById.set(a.id, a.isBlocked ?? false);
    }

    // El estado de bloqueo del backup se aplica con las mismas reglas que
    // SetAdminBlockedUseCase — nunca a la cuenta que importa (así la instancia nunca queda sin
    // ningún Admin con acceso: quien importa es Admin y sigue desbloqueado), solo si realmente
    // cambia, y cada cambio queda en la auditoría como ADMIN_BLOCKED_SET.
    const applyBlocked = async (adminId: string, isBlocked: boolean): Promise<void> => {
      if (adminId === actingUserId) return;
      if ((blockedById.get(adminId) ?? false) === isBlocked) return;
      await this.users.setAdminBlocked(adminId, isBlocked);
      blockedById.set(adminId, isBlocked);
      await this.auditLog.record({
        actorId: actingUserId,
        action: "ADMIN_BLOCKED_SET",
        targetType: "user",
        targetIds: [adminId],
        metadata: { isBlocked, source: "backup_import" },
      });
    };

    for (let index = 0; index < rawAdmins.length; index++) {
      const parsed = backupAdminSchema.safeParse(rawAdmins[index]);
      if (!parsed.success) {
        result.errors.push({ index, message: parsed.error.issues.map((i) => i.message).join("; ") });
        continue;
      }
      const data = parsed.data;
      const key = data.email.toLowerCase();
      try {
        const existingId = identifierToId.get(key);
        if (existingId) {
          // Nunca sobrescribir el passwordHash de una cuenta ya existente durante un
          // import — un backup no trae ninguna firma que pruebe que salió de esta misma
          // instancia, así que restaurar la contraseña "en silencio" permitía tomar el control de
          // cualquier Admin subiendo un backup con un passwordHash elegido a mano. El resto de
          // campos no sensibles (bloqueo, preferencias) sí se sigue aplicando.
          if (data.isBlocked !== undefined) await applyBlocked(existingId, data.isBlocked);
          if (data.preferences) await this.users.updatePreferences(existingId, data.preferences);
          result.updatedCount++;
          result.passwordsSkipped = (result.passwordsSkipped ?? 0) + 1;
        } else {
          const created = await this.users.create({ email: data.email, username: data.username, passwordHash: data.passwordHash });
          identifierToId.set(key, created.id);
          if (data.isBlocked) await applyBlocked(created.id, true);
          if (data.preferences) await this.users.updatePreferences(created.id, data.preferences);
          result.createdCount++;
        }
      } catch (err) {
        result.errors.push({ index, message: err instanceof Error ? err.message : "Error desconocido al procesar el admin" });
      }
    }

    return { result, identifierToId };
  }

  private async importViewers(
    rawViewers: unknown[],
    adminIdentifierToId: Map<string, string>,
    monitorIdByKey: Map<string, string>,
  ): Promise<ImportSectionResult> {
    const result: ImportSectionResult = { createdCount: 0, updatedCount: 0, errors: [] };
    const existing = await this.users.findAllViewersGlobal();
    const identifierToId = new Map<string, string>();
    for (const v of existing) {
      const key = (v.email ?? v.username ?? "").toLowerCase();
      if (key) identifierToId.set(key, v.id);
    }

    for (let index = 0; index < rawViewers.length; index++) {
      const parsed = backupViewerSchema.safeParse(rawViewers[index]);
      if (!parsed.success) {
        result.errors.push({ index, message: parsed.error.issues.map((i) => i.message).join("; ") });
        continue;
      }
      const data = parsed.data;
      const ownerAdminId = adminIdentifierToId.get(data.adminIdentifier.toLowerCase());
      if (!ownerAdminId) {
        result.errors.push({ index, message: `No se encontró el admin propietario '${data.adminIdentifier}' — impórtalo primero` });
        continue;
      }
      const resolvedPermissions = data.permissions.map((p) => {
        if (p.type === "monitor" && p.monitorName && p.monitorTarget) {
          const mappedId = monitorIdByKey.get(`${p.monitorName}-${p.monitorTarget}`);
          return { type: p.type, value: mappedId ?? p.value };
        }
        return { type: p.type, value: p.value };
      });
      const key = (data.email ?? data.username ?? "").toLowerCase();
      try {
        const existingId = identifierToId.get(key);
        if (existingId) {
          const updated = await this.users.updateViewerPermissions(ownerAdminId, existingId, {
            permissions: resolvedPermissions,
            isTvSessionEnabled: data.isTvSessionEnabled,
          });
          if (updated) result.updatedCount++;
          else result.errors.push({ index, message: "El viewer existe pero no pertenece al admin propietario indicado" });
        } else {
          await this.users.createViewer({
            email: data.email,
            username: data.username,
            passwordHash: data.passwordHash,
            role: "viewer",
            adminId: ownerAdminId,
            permissions: resolvedPermissions,
            isTvSessionEnabled: data.isTvSessionEnabled,
          });
          result.createdCount++;
        }
      } catch (err) {
        result.errors.push({ index, message: err instanceof Error ? err.message : "Error desconocido al procesar el viewer" });
      }
    }

    return result;
  }

  private async importNotifications(rawNotifications: unknown[], actingUserId: string): Promise<ImportSectionResult> {
    const result: ImportSectionResult = { createdCount: 0, updatedCount: 0, errors: [] };
    const existing = await this.notifications.findAll();
    const idByName = new Map(existing.map((n) => [n.name, n.id]));

    for (let index = 0; index < rawNotifications.length; index++) {
      const parsed = backupNotificationSchema.safeParse(rawNotifications[index]);
      if (!parsed.success) {
        result.errors.push({ index, message: parsed.error.issues.map((i) => i.message).join("; ") });
        continue;
      }
      const data = parsed.data;
      try {
        const existingId = idByName.get(data.name);
        if (existingId) {
          await this.notifications.update(existingId, {
            config: data.config,
            isActive: data.isActive,
            events: data.events,
            templates: data.templates,
          });
          result.updatedCount++;
        } else {
          const created = await this.notifications.create({
            userId: actingUserId,
            name: data.name,
            type: data.type,
            config: data.config,
            isActive: data.isActive,
            events: data.events,
            templates: data.templates,
          });
          idByName.set(data.name, created.id);
          result.createdCount++;
        }
      } catch (err) {
        result.errors.push({ index, message: err instanceof Error ? err.message : "Error desconocido al procesar el canal" });
      }
    }

    return result;
  }

  private async importMonitors(
    input: ImportBackupInput,
  ): Promise<{ importedCount: number; updatedCount: number; monitorIdByKey: Map<string, string> }> {
    const existing = await this.monitors.findAll();
    const existingCount = existing.length;

    const existingMap = new Map(existing.map((m) => [`${m.name}-${m.target}`, m]));
    const monitorIdByKey = new Map(existing.map((m) => [`${m.name}-${m.target}`, m.id]));

    let importedCount = 0;
    let updatedCount = 0;

    let newCount = 0;
    for (const item of input.monitors ?? []) {
      const key = `${item.name}-${item.target}`;
      if (!existingMap.has(key)) {
        newCount++;
      }
    }

    if (existingCount + newCount > 50) {
      throw new QuotaExceededError(
        `La importación excede el límite de 50 monitores. Actuales: ${existingCount}, Nuevos a crear: ${newCount}`,
      );
    }

    for (const item of input.monitors ?? []) {
      const key = `${item.name}-${item.target}`;
      const found = existingMap.get(key);

      if (found) {
        const updated = await this.monitors.update(found.id, {
          ...item,
        });
        if (updated) {
          if (updated.isActive) {
            this.scheduler.reschedule(updated);
          } else {
            this.scheduler.unschedule(updated.id);
          }
          await applySkipCveTransition(this.vulnCleanup, updated.id, Boolean(found.skipCveAnalysis), Boolean(updated.skipCveAnalysis));
          updatedCount++;
        }
      } else {
        let pushToken: string | undefined;
        if (item.type === "push") {
          pushToken = crypto.randomUUID();
        }

        const created = await this.monitors.create({
          ...item,
          userId: input.userId,
          pushToken,
        });

        if (created.isActive) {
          this.scheduler.schedule(created);
        }
        monitorIdByKey.set(key, created.id);
        importedCount++;
      }
    }

    return { importedCount, updatedCount, monitorIdByKey };
  }
}
