// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { PurgeInstanceUseCase } from "./purge-instance.usecase";
import { IUserRepository } from "../../ports/repositories/user-repository";
import { IMonitorRepository } from "../../ports/repositories/monitor-repository";
import { INotificationRepository } from "../../ports/repositories/notification-repository";
import { IApiKeyRepository } from "../../ports/repositories/api-key-repository";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { IBackupRepository } from "../../ports/repositories/backup-repository";
import { IScheduler } from "../../ports/services/scheduler";
import { IMonitor } from "../../../domain/entities/monitor";
import { IUser } from "../../../domain/entities/user";
import { NotFoundError, ValidationError } from "../../../domain/errors/domain-error";
import { IPasswordHasher } from "../../ports/services/security";
import { stub } from "../../../test-support/stub";

// QA-021: la purga exige la contraseña actual de quien la ejecuta.
const ACTOR: IUser = {
  id: "actor-1",
  email: "actor@azkin.test",
  passwordHash: "hash-actor",
  role: "admin",
  permissions: [],
  preferences: { themeMode: null },
  createdAt: new Date(),
  updatedAt: new Date(),
};
const hasher: IPasswordHasher = { hash: async (p) => p, compare: async (plain) => plain === "correcta" };
const AUTH = { actorId: "actor-1", currentPassword: "correcta" };

function makeMonitor(overrides: Partial<IMonitor> = {}): IMonitor {
  return {
    id: "m-1",
    userId: "admin-1",
    name: "Sitio",
    type: "http",
    target: "https://sitio.test",
    interval: 60,
    retries: 0,
    retryInterval: 60,
    group: null,
    tags: [],
    isActive: true,
    notificationIds: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeSeedAdmin(): IUser {
  return {
    id: "admin-seed",
    email: "seed@azkin.test",
    username: "seed",
    passwordHash: "hash",
    role: "admin",
    permissions: [],
    preferences: { themeMode: null },
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

function makeUsersRepo(seedAdmin: IUser | null, deleteAllUsersExcept?: IUserRepository["deleteAllUsersExcept"]): IUserRepository {
  return stub<IUserRepository>({
    create: async () => { throw new Error("not implemented"); },
    findByEmail: async () => null,
    findByIdentifier: async (identifier) => (seedAdmin && (seedAdmin.email === identifier || seedAdmin.username === identifier) ? seedAdmin : null),
    findById: async (id) => (id === ACTOR.id ? ACTOR : null),
    changePassword: async () => true,
    countAdmins: async () => 1,
    findAllAdmins: async () => (seedAdmin ? [seedAdmin] : []),
    findAllViewersGlobal: async () => [],
    updateAdminEmail: async () => null,
    setAdminBlocked: async () => null,
    deleteAdmin: async () => true,
    setPasswordResetToken: async () => undefined,
    consumePasswordResetToken: async () => null,
    createViewer: async () => { throw new Error("not implemented"); },
    findAllViewers: async () => [],
    findViewerById: async () => null,
    updateViewerPermissions: async () => null,
    deleteViewer: async () => true,
    updatePreferences: async () => undefined,
    deleteAllUsersExcept: deleteAllUsersExcept ?? (async () => ({ deletedAdmins: 0, deletedViewers: 0 })),
  });
}

function makeDeps(overrides: {
  users: IUserRepository;
  monitors?: Partial<IMonitorRepository>;
  notifications?: Partial<INotificationRepository>;
  apiKeys?: Partial<IApiKeyRepository>;
  auditLog?: Partial<IAuditLogRepository>;
  backups?: Partial<IBackupRepository>;
  scheduler?: Partial<IScheduler>;
}) {
  const unscheduled: string[] = [];
  const monitors = stub<IMonitorRepository>({
    create: async () => { throw new Error("not implemented"); },
    findAll: async () => [],
    findById: async () => null,
    update: async () => null,
    delete: async () => true,
    deleteMany: async () => 0,
    deleteAll: async () => 3,
    findAllActive: async () => [makeMonitor()],
    distinctTags: async () => [],
    ...overrides.monitors,
  });
  const notifications: INotificationRepository = {
    create: async () => { throw new Error("not implemented"); },
    findAll: async () => [],
    findById: async () => null,
    update: async () => null,
    delete: async () => true,
    deleteAll: async () => 2,
    ...overrides.notifications,
  };
  const apiKeys: IApiKeyRepository = {
    create: async () => { throw new Error("not implemented"); },
    findByHash: async () => null,
    findAllByAdmin: async () => [],
    revoke: async () => true,
    delete: async () => true,
    touchLastUsed: async () => undefined,
    deleteAll: async () => 1,
    ...overrides.apiKeys,
  };
  const auditLog = stub<IAuditLogRepository>({
    record: async (data) => ({ id: "audit-1", createdAt: new Date(), ...data }),
    listRecent: async () => [],
    listAll: async () => [],
    deleteAll: async () => 5,
    ...overrides.auditLog,
  });
  const backups = stub<IBackupRepository>({
    create: async () => { throw new Error("not implemented"); },
    findAll: async () => [],
    findById: async () => null,
    deleteAll: async () => 4,
    ...overrides.backups,
  });
  const scheduler: IScheduler = {
    start: async () => undefined,
    schedule: () => undefined,
    reschedule: () => undefined,
    unschedule: (id) => unscheduled.push(id),
    stopAll: () => undefined,
    receivePushHeartbeat: async () => undefined,
    ...overrides.scheduler,
  };
  return { monitors, notifications, apiKeys, auditLog, backups, scheduler, unscheduled };
}

test("PurgeInstanceUseCase borra todo (monitores, canales, api keys, auditoría, respaldos y demás cuentas) conservando solo al admin de AZKIN_FIRST_ADMIN_EMAIL", async () => {
  const seedAdmin = makeSeedAdmin();
  let purgeExceptCalledWith: string | undefined;
  const users = makeUsersRepo(seedAdmin, async (keepUserId) => {
    purgeExceptCalledWith = keepUserId;
    return { deletedAdmins: 2, deletedViewers: 3 };
  });
  const { monitors, notifications, apiKeys, auditLog, backups, scheduler, unscheduled } = makeDeps({ users });

  const useCase = new PurgeInstanceUseCase(users, monitors, notifications, apiKeys, auditLog, backups, scheduler, hasher);
  const result = await useCase.execute({ firstAdminEmail: "seed@azkin.test", ...AUTH });

  assert.equal(result.keptAdminId, "admin-seed");
  assert.equal(purgeExceptCalledWith, "admin-seed");
  assert.equal(result.deletedAdmins, 2);
  assert.equal(result.deletedViewers, 3);
  assert.equal(result.deletedMonitors, 3);
  assert.equal(result.deletedNotifications, 2);
  assert.equal(result.deletedApiKeys, 1);
  assert.equal(result.deletedAuditLogs, 5);
  assert.equal(result.deletedBackups, 4);
  assert.deepEqual(unscheduled, ["m-1"]);
});

test("PurgeInstanceUseCase rechaza la purga si no hay AZKIN_FIRST_ADMIN_EMAIL ni AZKIN_FIRST_ADMIN_NAME configurado, sin borrar nada", async () => {
  const users = makeUsersRepo(null);
  const { monitors, notifications, apiKeys, auditLog, backups, scheduler } = makeDeps({ users });
  let monitorsDeleted = false;
  monitors.deleteAll = async () => {
    monitorsDeleted = true;
    return 0;
  };

  const useCase = new PurgeInstanceUseCase(users, monitors, notifications, apiKeys, auditLog, backups, scheduler, hasher);

  await assert.rejects(() => useCase.execute({ ...AUTH }), ValidationError);
  assert.equal(monitorsDeleted, false);
});

test("PurgeInstanceUseCase cancela la purga si el admin de AZKIN_FIRST_ADMIN_EMAIL/NAME no existe, sin borrar nada", async () => {
  const users = makeUsersRepo(null);
  const { monitors, notifications, apiKeys, auditLog, backups, scheduler } = makeDeps({ users });
  let monitorsDeleted = false;
  monitors.deleteAll = async () => {
    monitorsDeleted = true;
    return 0;
  };

  const useCase = new PurgeInstanceUseCase(users, monitors, notifications, apiKeys, auditLog, backups, scheduler, hasher);

  await assert.rejects(() => useCase.execute({ firstAdminEmail: "no-existe@azkin.test", ...AUTH }), NotFoundError);
  assert.equal(monitorsDeleted, false);
});

test("QA-021: PurgeInstanceUseCase rechaza la purga con una contraseña incorrecta, sin borrar nada", async () => {
  const users = makeUsersRepo(makeSeedAdmin());
  const { monitors, notifications, apiKeys, auditLog, backups, scheduler } = makeDeps({ users });
  let monitorsDeleted = false;
  monitors.deleteAll = async () => {
    monitorsDeleted = true;
    return 0;
  };
  const useCase = new PurgeInstanceUseCase(users, monitors, notifications, apiKeys, auditLog, backups, scheduler, hasher);

  await assert.rejects(
    () => useCase.execute({ firstAdminEmail: "seed@azkin.test", actorId: "actor-1", currentPassword: "otra" }),
    ValidationError,
  );
  assert.equal(monitorsDeleted, false);
});

test("QA-021: PurgeInstanceUseCase deja un registro INSTANCE_PURGED con actor e IP DESPUÉS de vaciar la auditoría", async () => {
  const users = makeUsersRepo(makeSeedAdmin());
  const events: string[] = [];
  let purgedMetadata: Record<string, unknown> | undefined;
  const { monitors, notifications, apiKeys, auditLog, backups, scheduler } = makeDeps({
    users,
    auditLog: {
      deleteAll: async () => {
        events.push("deleteAll");
        return 5;
      },
      record: async (data) => {
        events.push(data.action);
        purgedMetadata = data.metadata as Record<string, unknown>;
        return { id: "audit-x", createdAt: new Date(), ...data };
      },
    },
  });
  const useCase = new PurgeInstanceUseCase(users, monitors, notifications, apiKeys, auditLog, backups, scheduler, hasher);

  await useCase.execute({ firstAdminEmail: "seed@azkin.test", ...AUTH, ip: "10.0.0.7" });

  assert.deepEqual(events, ["deleteAll", "INSTANCE_PURGED"]);
  assert.equal(purgedMetadata?.ip, "10.0.0.7");
  assert.equal(purgedMetadata?.actorIdentifier, "actor@azkin.test");
});
