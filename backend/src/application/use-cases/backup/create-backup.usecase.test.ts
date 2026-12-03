// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { CreateBackupUseCase } from "./create-backup.usecase";
import { IMonitorRepository } from "../../ports/repositories/monitor-repository";
import { IBackupRepository } from "../../ports/repositories/backup-repository";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { INotificationRepository } from "../../ports/repositories/notification-repository";
import { IUserRepository } from "../../ports/repositories/user-repository";
import { IMonitor } from "../../../domain/entities/monitor";
import { INotification } from "../../../domain/entities/notification";
import { IUser } from "../../../domain/entities/user";
import { IBackup } from "../../../domain/entities/backup";
import { stub } from "../../../test-support/stub";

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

function makeAdmin(overrides: Partial<IUser> = {}): IUser {
  return {
    id: "admin-1",
    email: "admin@azkin.test",
    username: "admin",
    passwordHash: "hash-admin",
    role: "admin",
    permissions: [],
    preferences: { themeMode: null },
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeViewer(overrides: Partial<IUser> = {}): IUser {
  return {
    id: "viewer-1",
    email: "viewer@azkin.test",
    passwordHash: "hash-viewer",
    role: "viewer",
    adminId: "admin-1",
    permissions: [{ type: "all" }],
    preferences: { themeMode: null },
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeNotification(overrides: Partial<INotification> = {}): INotification {
  return {
    id: "n-1",
    userId: "admin-1",
    name: "Canal Email",
    type: "email",
    config: { email: "alerta@azkin.test" },
    isActive: true,
    events: "all",
    templates: {},
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

const noopMonitors = stub<IMonitorRepository>({
  create: async () => { throw new Error("not implemented"); },
  findAll: async () => [],
  findById: async () => null,
  update: async () => null,
  delete: async () => true,
  deleteMany: async () => 0,
  deleteAll: async () => 0,
  findAllActive: async () => [],
  distinctTags: async () => [],
});

const noopUsers = stub<IUserRepository>({
  create: async () => { throw new Error("not implemented"); },
  findByEmail: async () => null,
  findByIdentifier: async () => null,
  findById: async () => null,
  changePassword: async () => true,
  countAdmins: async () => 1,
  findAllAdmins: async () => [],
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
  deleteAllUsersExcept: async () => ({ deletedAdmins: 0, deletedViewers: 0 }),
});

const noopNotifications: INotificationRepository = {
  create: async () => { throw new Error("not implemented"); },
  findAll: async () => [],
  findById: async () => null,
  update: async () => null,
  delete: async () => true,
  deleteAll: async () => 0,
};

function makeBackupsRepo(overrides: Partial<IBackupRepository> = {}) {
  const created: { userId: string; strategy: string; payload: unknown }[] = [];
  const repo = stub<IBackupRepository>({
    create: async (data) => {
      created.push(data);
      return { id: "backup-1", userId: data.userId, strategy: data.strategy, payload: data.payload, createdAt: new Date() } as IBackup;
    },
    findAll: async () => [],
    findById: async () => null,
    deleteAll: async () => 0,
    ...overrides,
  });
  return { repo, created };
}

const noopAuditLog = stub<IAuditLogRepository>({
  record: async (data) => ({ id: "audit-1", createdAt: new Date(), ...data }),
  listRecent: async () => [],
  listAll: async () => [],
  deleteAll: async () => 0,
});

test("CreateBackupUseCase incluye monitores, canales y admins/viewers en el mismo respaldo (atómico)", async () => {
  const monitors: IMonitorRepository = { ...noopMonitors, findAll: async () => [makeMonitor()] };
  const notifications: INotificationRepository = { ...noopNotifications, findAll: async () => [makeNotification()] };
  const users: IUserRepository = {
    ...noopUsers,
    findAllAdmins: async () => [makeAdmin()],
    findAllViewersGlobal: async () => [makeViewer()],
  };
  const { repo: backups, created } = makeBackupsRepo();

  const useCase = new CreateBackupUseCase(monitors, backups, noopAuditLog, notifications, users);
  await useCase.execute({ userId: "admin-1", strategy: "accumulate" });

  assert.equal(created.length, 1);
  const payload = created[0].payload as any;
  assert.equal(payload.version, "2.0");
  assert.equal(payload.monitors.length, 1);
  assert.equal(payload.monitors[0].name, "Sitio");
  assert.equal(payload.notifications.length, 1);
  assert.equal(payload.notifications[0].name, "Canal Email");
  assert.equal(payload.admins.length, 1);
  assert.equal(payload.admins[0].email, "admin@azkin.test");
  assert.equal(payload.admins[0].passwordHash, "hash-admin");
  assert.equal(payload.viewers.length, 1);
  assert.equal(payload.viewers[0].email, "viewer@azkin.test");
  assert.equal(payload.viewers[0].adminIdentifier, "admin@azkin.test");
});

test("CreateBackupUseCase deja admins/viewers/notifications vacíos si no hay nada configurado", async () => {
  const { repo: backups, created } = makeBackupsRepo();
  const useCase = new CreateBackupUseCase(noopMonitors, backups, noopAuditLog, noopNotifications, noopUsers);

  await useCase.execute({ userId: "admin-1", strategy: "accumulate" });

  const payload = created[0].payload as any;
  assert.deepEqual(payload.admins, []);
  assert.deepEqual(payload.viewers, []);
  assert.deepEqual(payload.notifications, []);
});
