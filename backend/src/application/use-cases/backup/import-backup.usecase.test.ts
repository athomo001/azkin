// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { ImportBackupUseCase } from "./import-backup.usecase";
import { IMonitorRepository, CreateMonitorData } from "../../ports/repositories/monitor-repository";
import { INotificationRepository, CreateNotificationData } from "../../ports/repositories/notification-repository";
import { IUserRepository, CreateUserData, CreateViewerData } from "../../ports/repositories/user-repository";
import { IScheduler } from "../../ports/services/scheduler";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { IMonitor } from "../../../domain/entities/monitor";
import { IUser } from "../../../domain/entities/user";
import { stub } from "../../../test-support/stub";

// Los schemas de import ahora exigen que passwordHash tenga forma de hash bcrypt real.
const FAKE_BCRYPT_HASH_A = "$2b$10$" + "a".repeat(53);
const FAKE_BCRYPT_HASH_B = "$2b$10$" + "b".repeat(53);

function makeMonitor(overrides: Partial<IMonitor> = {}): IMonitor {
  return {
    id: "m-existing",
    userId: "admin-1",
    name: "Existing",
    type: "http",
    target: "https://existing.test",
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

function makeMonitorsRepo(existing: IMonitor[] = []): IMonitorRepository {
  return stub<IMonitorRepository>({
    create: async (data) => makeMonitor({ id: `new-monitor-${Math.random()}`, name: data.name, target: data.target }),
    findAll: async () => existing,
    findById: async () => null,
    update: async (id, data) => makeMonitor({ id, name: data.name ?? "Existing", target: data.target ?? "https://existing.test" }),
    delete: async () => true,
    deleteMany: async () => 0,
    deleteAll: async () => 0,
    findAllActive: async () => [],
    distinctTags: async () => [],
  });
}

const scheduler: IScheduler = {
  start: async () => undefined,
  schedule: () => undefined,
  reschedule: () => undefined,
  unschedule: () => undefined,
  stopAll: () => undefined,
  receivePushHeartbeat: async () => undefined,
};

const auditLog = stub<IAuditLogRepository>({
  record: async (data) => ({ id: "log-1", targetIds: data.targetIds ?? [], metadata: data.metadata ?? {}, createdAt: new Date(), ...data }),
  listRecent: async () => [],
  listAll: async () => [],
  deleteAll: async () => 0,
});

function makeUsersRepo(seedAdmins: IUser[] = [], seedViewers: IUser[] = []) {
  const admins = [...seedAdmins];
  const viewers = [...seedViewers];
  let seq = 0;
  const repo = stub<IUserRepository>({
    create: async (data: CreateUserData) => {
      const user: IUser = {
        id: `admin-new-${++seq}`,
        email: data.email,
        username: data.username,
        passwordHash: data.passwordHash,
        role: "admin",
        permissions: [],
        preferences: { themeMode: null },
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      admins.push(user);
      return user;
    },
    findByEmail: async (email) => admins.find((a) => a.email === email) ?? null,
    findByIdentifier: async () => null,
    findById: async () => null,
    changePassword: async (id, hash) => {
      const a = admins.find((x) => x.id === id);
      if (a) a.passwordHash = hash;
      return !!a;
    },
    countAdmins: async () => admins.length,
    findAllAdmins: async () => admins,
    findAllViewersGlobal: async () => viewers,
    updateAdminEmail: async () => null,
    setAdminBlocked: async (id, isBlocked) => {
      const a = admins.find((x) => x.id === id);
      if (a) a.isBlocked = isBlocked;
      return a ?? null;
    },
    deleteAdmin: async () => true,
    setPasswordResetToken: async () => undefined,
    consumePasswordResetToken: async () => null,
    createViewer: async (data: CreateViewerData) => {
      const user: IUser = {
        id: `viewer-new-${++seq}`,
        email: data.email,
        username: data.username,
        passwordHash: data.passwordHash,
        role: "viewer",
        adminId: data.adminId,
        permissions: data.permissions,
        isTvSessionEnabled: data.isTvSessionEnabled,
        preferences: { themeMode: null },
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      viewers.push(user);
      return user;
    },
    findAllViewers: async (adminId) => viewers.filter((v) => v.adminId === adminId),
    findViewerById: async () => null,
    updateViewerPermissions: async (adminId, id, data) => {
      const v = viewers.find((x) => x.id === id && x.adminId === adminId);
      if (!v) return null;
      v.permissions = data.permissions ?? v.permissions;
      if (data.isTvSessionEnabled !== undefined) v.isTvSessionEnabled = data.isTvSessionEnabled;
      return v;
    },
    deleteViewer: async () => true,
    updatePreferences: async (userId, prefs) => {
      const u = admins.find((x) => x.id === userId) ?? viewers.find((x) => x.id === userId);
      if (u) u.preferences = prefs;
    },
    deleteAllUsersExcept: async () => ({ deletedAdmins: 0, deletedViewers: 0 }),
  });
  return { repo, admins, viewers };
}

function makeNotificationsRepo() {
  const created: CreateNotificationData[] = [];
  const existing: { id: string; name: string }[] = [];
  let seq = 0;
  const repo: INotificationRepository = {
    create: async (data) => {
      created.push(data);
      const n = { id: `notif-${++seq}`, name: data.name };
      existing.push(n);
      return {
        id: n.id,
        userId: data.userId,
        name: data.name,
        type: data.type,
        config: data.config,
        isActive: data.isActive ?? true,
        events: data.events ?? "all",
        templates: data.templates ?? {},
        createdAt: new Date(),
        updatedAt: new Date(),
      };
    },
    findAll: async () =>
      existing.map((e) => ({
        id: e.id,
        userId: "admin-1",
        name: e.name,
        type: "email" as const,
        config: {},
        isActive: true,
        events: "all" as const,
        templates: {},
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
    findById: async () => null,
    update: async () => null,
    delete: async () => true,
    deleteAll: async () => 0,
  };
  return { repo, created };
}

test("ImportBackupUseCase restaura admins, viewers (resolviendo adminIdentifier), canales y monitores desde un respaldo completo v2.0", async () => {
  const { repo: users, admins, viewers } = makeUsersRepo();
  const { repo: notifications, created: createdNotifications } = makeNotificationsRepo();
  const monitors = makeMonitorsRepo([]);

  const useCase = new ImportBackupUseCase(monitors, scheduler, notifications, users, auditLog);

  const result = await useCase.execute({
    userId: "importer-1",
    monitors: [{ name: "FOSS", type: "http", target: "https://foss.test", interval: 60, retries: 0, retryInterval: 60, group: null, tags: [], notificationIds: [] } as Omit<CreateMonitorData, "userId" | "pushToken">],
    admins: [{ email: "admin@azkin.test", username: "admin", passwordHash: FAKE_BCRYPT_HASH_A }],
    viewers: [
      {
        email: "viewer@azkin.test",
        passwordHash: FAKE_BCRYPT_HASH_B,
        adminIdentifier: "admin@azkin.test",
        permissions: [{ type: "all" }],
      },
    ],
    notifications: [{ name: "Canal Email", type: "email", config: { email: "alerta@azkin.test" } }],
  });

  assert.equal(result.admins.createdCount, 1);
  assert.equal(result.admins.errors.length, 0);
  assert.equal(admins[0].email, "admin@azkin.test");

  assert.equal(result.viewers.createdCount, 1);
  assert.equal(result.viewers.errors.length, 0);
  assert.equal(viewers[0].adminId, admins[0].id);

  assert.equal(result.notifications.createdCount, 1);
  assert.equal(createdNotifications[0].name, "Canal Email");

  assert.equal(result.importedCount, 1);
});

test("ImportBackupUseCase acumula un error por viewer cuyo adminIdentifier no corresponde a ningún admin importado ni existente", async () => {
  const { repo: users } = makeUsersRepo();
  const { repo: notifications } = makeNotificationsRepo();
  const monitors = makeMonitorsRepo([]);

  const useCase = new ImportBackupUseCase(monitors, scheduler, notifications, users, auditLog);

  const result = await useCase.execute({
    userId: "importer-1",
    monitors: [],
    viewers: [
      {
        email: "huerfano@azkin.test",
        passwordHash: FAKE_BCRYPT_HASH_A,
        adminIdentifier: "no-existe@azkin.test",
        permissions: [],
      },
    ],
  });

  assert.equal(result.viewers.createdCount, 0);
  assert.equal(result.viewers.errors.length, 1);
  assert.equal(result.viewers.errors[0].index, 0);
});

test("ImportBackupUseCase actualiza (no duplica) un admin existente con el mismo email, pero NUNCA sobrescribe su passwordHash", async () => {
  const existingAdmin: IUser = {
    id: "admin-1",
    email: "admin@azkin.test",
    passwordHash: "hash-viejo",
    role: "admin",
    permissions: [],
    preferences: { themeMode: null },
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const { repo: users, admins } = makeUsersRepo([existingAdmin]);
  const { repo: notifications } = makeNotificationsRepo();
  const monitors = makeMonitorsRepo([]);

  const useCase = new ImportBackupUseCase(monitors, scheduler, notifications, users, auditLog);

  const result = await useCase.execute({
    userId: "importer-1",
    monitors: [],
    admins: [{ email: "admin@azkin.test", passwordHash: FAKE_BCRYPT_HASH_B }],
  });

  assert.equal(result.admins.createdCount, 0);
  assert.equal(result.admins.updatedCount, 1);
  assert.equal(result.admins.passwordsSkipped, 1, "debe reportar que se omitió sobrescribir la contraseña");
  assert.equal(admins.length, 1);
  assert.equal(admins[0].passwordHash, "hash-viejo", "un import no debe poder pisar la contraseña de una cuenta ya existente");
});

test("ImportBackupUseCase rechaza un passwordHash que no tiene forma de hash bcrypt", async () => {
  const { repo: users } = makeUsersRepo();
  const { repo: notifications } = makeNotificationsRepo();
  const monitors = makeMonitorsRepo([]);

  const useCase = new ImportBackupUseCase(monitors, scheduler, notifications, users, auditLog);

  const result = await useCase.execute({
    userId: "importer-1",
    monitors: [],
    admins: [{ email: "atacante@azkin.test", passwordHash: "no-es-un-hash-bcrypt" }],
  });

  assert.equal(result.admins.createdCount, 0);
  assert.equal(result.admins.errors.length, 1);
});

test("ImportBackupUseCase acepta preferences en formato legado (nyanCatMode) y lo normaliza a themeMode='nyancat'", async () => {
  const { repo: users, admins } = makeUsersRepo();
  const { repo: notifications } = makeNotificationsRepo();
  const monitors = makeMonitorsRepo([]);

  const useCase = new ImportBackupUseCase(monitors, scheduler, notifications, users, auditLog);

  const result = await useCase.execute({
    userId: "importer-1",
    monitors: [],
    admins: [
      {
        email: "legado@azkin.test",
        passwordHash: FAKE_BCRYPT_HASH_A,
        preferences: { nyanCatMode: true },
      },
    ],
  });

  assert.equal(result.admins.createdCount, 1);
  assert.equal(result.admins.errors.length, 0);
  assert.deepEqual(admins[0].preferences, { themeMode: "nyancat" });
});

test("ImportBackupUseCase acepta preferences en formato actual (themeMode) sin transformarlo", async () => {
  const { repo: users, admins } = makeUsersRepo();
  const { repo: notifications } = makeNotificationsRepo();
  const monitors = makeMonitorsRepo([]);

  const useCase = new ImportBackupUseCase(monitors, scheduler, notifications, users, auditLog);

  await useCase.execute({
    userId: "importer-1",
    monitors: [],
    admins: [
      {
        email: "actual@azkin.test",
        passwordHash: FAKE_BCRYPT_HASH_A,
        preferences: { themeMode: "sonic" },
      },
    ],
  });

  assert.deepEqual(admins[0].preferences, { themeMode: "sonic" });
});

test("ImportBackupUseCase acepta un respaldo v1.0 (solo monitors, sin las demás secciones) sin fallar", async () => {
  const { repo: users } = makeUsersRepo();
  const { repo: notifications } = makeNotificationsRepo();
  const monitors = makeMonitorsRepo([]);

  const useCase = new ImportBackupUseCase(monitors, scheduler, notifications, users, auditLog);

  const result = await useCase.execute({
    userId: "importer-1",
    monitors: [{ name: "Sitio Viejo", type: "http", target: "https://viejo.test", interval: 60, retries: 0, retryInterval: 60, group: null, tags: [], notificationIds: [] } as Omit<CreateMonitorData, "userId" | "pushToken">],
  });

  assert.equal(result.importedCount, 1);
  assert.equal(result.admins.createdCount, 0);
  assert.equal(result.admins.errors.length, 0);
  assert.equal(result.viewers.createdCount, 0);
  assert.equal(result.notifications.createdCount, 0);
});

function makeAdmin(id: string, email: string, isBlocked = false): IUser {
  return {
    id,
    email,
    passwordHash: "hash",
    role: "admin",
    permissions: [],
    isBlocked,
    preferences: { themeMode: null },
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

test("Importar un backup nunca bloquea a quien importa, aunque el JSON lo marque bloqueado", async () => {
  const { repo: users, admins } = makeUsersRepo([makeAdmin("importer-1", "yo@azkin.test"), makeAdmin("admin-2", "otro@azkin.test")]);
  const { repo: notifications } = makeNotificationsRepo();
  const actions: string[] = [];
  const spyLog = { ...auditLog, record: async (data: Parameters<typeof auditLog.record>[0]) => { actions.push(data.action); return auditLog.record(data); } };
  const useCase = new ImportBackupUseCase(makeMonitorsRepo([]), scheduler, notifications, users, spyLog);

  await useCase.execute({
    userId: "importer-1",
    monitors: [],
    admins: [
      { email: "yo@azkin.test", passwordHash: FAKE_BCRYPT_HASH_B, isBlocked: true },
      { email: "otro@azkin.test", passwordHash: FAKE_BCRYPT_HASH_B, isBlocked: true },
    ],
  });

  assert.equal(admins.find((a) => a.id === "importer-1")?.isBlocked ?? false, false, "quien importa sigue desbloqueado");
  assert.equal(admins.find((a) => a.id === "admin-2")?.isBlocked, true);
  assert.deepEqual(actions.filter((a) => a === "ADMIN_BLOCKED_SET").length, 1, "cada cambio de bloqueo queda auditado");
});

test("Importar no toca ni audita un bloqueo que no cambia", async () => {
  const { repo: users } = makeUsersRepo([makeAdmin("importer-1", "yo@azkin.test"), makeAdmin("admin-2", "otro@azkin.test", true)]);
  const { repo: notifications } = makeNotificationsRepo();
  const actions: string[] = [];
  const spyLog = { ...auditLog, record: async (data: Parameters<typeof auditLog.record>[0]) => { actions.push(data.action); return auditLog.record(data); } };
  const useCase = new ImportBackupUseCase(makeMonitorsRepo([]), scheduler, notifications, users, spyLog);

  await useCase.execute({
    userId: "importer-1",
    monitors: [],
    admins: [{ email: "otro@azkin.test", passwordHash: FAKE_BCRYPT_HASH_B, isBlocked: true }],
  });

  assert.equal(actions.includes("ADMIN_BLOCKED_SET"), false);
});

test("ImportBackupUseCase rechaza con un mensaje claro un archivo sin ninguna sección (no un 500)", async () => {
  const { repo: users } = makeUsersRepo();
  const { repo: notifications } = makeNotificationsRepo();
  const useCase = new ImportBackupUseCase(makeMonitorsRepo([]), scheduler, notifications, users, auditLog);

  // P. ej. el sobre de un respaldo cifrado subido a una versión que no sabe descifrarlo.
  await assert.rejects(
    useCase.execute({ userId: "importer-1" }),
    (err: Error) => err.name === "ValidationError" && /no es un respaldo de Azkin/.test(err.message),
  );
  await assert.rejects(
    useCase.execute({ userId: "importer-1", monitors: { a: 1 } as unknown as [] }),
    (err: Error) => err.name === "ValidationError" && /«monitors» no es una lista/.test(err.message),
  );
});

test("ImportBackupUseCase importa un respaldo sin monitores (solo cuentas o canales)", async () => {
  const { repo: users } = makeUsersRepo();
  const { repo: notifications } = makeNotificationsRepo();
  const useCase = new ImportBackupUseCase(makeMonitorsRepo([]), scheduler, notifications, users, auditLog);

  const result = await useCase.execute({ userId: "importer-1", notifications: [] });
  assert.equal(result.importedCount, 0);
  assert.equal(result.updatedCount, 0);
});

test("ImportBackupUseCase re-enlaza permisos de tipo monitor al nuevo ID del monitor importado", async () => {
  const { repo: users, viewers } = makeUsersRepo();
  const { repo: notifications } = makeNotificationsRepo();
  const monitors = makeMonitorsRepo([]);
  let createdMonitorId = "";
  const origCreate = monitors.create;
  monitors.create = async (data) => {
    const created = await origCreate(data);
    createdMonitorId = created.id;
    return created;
  };
  const useCase = new ImportBackupUseCase(monitors, scheduler, notifications, users, auditLog);

  const result = await useCase.execute({
    userId: "importer-1",
    monitors: [
      {
        name: "Sitio Protegido",
        type: "http",
        target: "https://protegido.test",
        interval: 60,
        retries: 0,
        retryInterval: 60,
        group: null,
        tags: [],
        notificationIds: [],
      } as Omit<CreateMonitorData, "userId" | "pushToken">,
    ],
    admins: [{ email: "admin@azkin.test", username: "admin", passwordHash: FAKE_BCRYPT_HASH_A }],
    viewers: [
      {
        email: "viewer@azkin.test",
        passwordHash: FAKE_BCRYPT_HASH_B,
        adminIdentifier: "admin@azkin.test",
        permissions: [
          {
            type: "monitor",
            value: "6a6777abf0cf21fbf9ba4c03",
            monitorName: "Sitio Protegido",
            monitorTarget: "https://protegido.test",
          },
        ],
      },
    ],
  });

  assert.equal(result.importedCount, 1);
  assert.equal(result.viewers.createdCount, 1);
  assert.ok(createdMonitorId);
  assert.equal(viewers[0].permissions[0].type, "monitor");
  assert.equal(viewers[0].permissions[0].value, createdMonitorId);
});
