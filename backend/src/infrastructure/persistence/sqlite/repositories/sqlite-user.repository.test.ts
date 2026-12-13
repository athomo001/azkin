// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { openTestDb } from "../../../../test-support/sqlite-test-db";
import { SqliteDb } from "../sqlite-db";
import { SqliteUserRepository } from "./sqlite-user.repository";

const MISSING = "507f1f77bcf86cd799439099";

async function withRepo(fn: (repo: SqliteUserRepository, db: SqliteDb, clock: { now: number }) => Promise<void>): Promise<void> {
  const db = openTestDb();
  const clock = { now: Date.UTC(2026, 11, 11, 10, 0, 0) };
  try {
    await fn(new SqliteUserRepository(db, () => clock.now), db, clock);
  } finally {
    db.close();
  }
}

test("usuarios: crear admin normaliza email y username, y el hash solo vuelve en login", async () => {
  await withRepo(async (repo) => {
    const admin = await repo.create({ email: "  Root@Example.COM ", username: " Root ", passwordHash: "hash-1" });
    assert.match(admin.id, /^[0-9a-f]{24}$/);
    assert.equal(admin.email, "root@example.com");
    assert.equal(admin.username, "root");
    assert.equal(admin.role, "admin");
    assert.equal(admin.adminId, undefined);
    assert.deepEqual(admin.permissions, []);
    assert.equal(admin.isTvSessionEnabled, false);
    assert.equal(admin.isBlocked, false);
    assert.equal(admin.tokenVersion, 0);
    assert.deepEqual(admin.preferences, { themeMode: null });
    assert.equal(admin.passwordHash, "");

    assert.equal((await repo.findByEmail("ROOT@example.com"))?.passwordHash, "hash-1");
    assert.equal((await repo.findByIdentifier(" root "))?.id, admin.id);
    assert.equal((await repo.findByIdentifier("Root@Example.com"))?.passwordHash, "hash-1");
    assert.equal(await repo.findByIdentifier("nadie"), null);

    const byId = await repo.findById(admin.id.toUpperCase());
    assert.equal(byId?.id, admin.id);
    assert.equal(byId?.passwordHash, "");
    assert.equal(await repo.findById("no-es-id"), null);
    assert.equal(await repo.findById(MISSING), null);
  });
});

test("usuarios: el email es único sin distinguir mayúsculas y el username vacío queda sin asignar", async () => {
  await withRepo(async (repo) => {
    const a = await repo.create({ email: "a@example.com", username: "  ", passwordHash: "h" });
    const b = await repo.create({ email: "b@example.com", passwordHash: "h" });
    assert.equal(a.username, undefined);
    assert.equal(b.username, undefined);
    await assert.rejects(repo.create({ email: "A@EXAMPLE.COM", passwordHash: "h" }), /UNIQUE/);
    assert.equal(await repo.countAdmins(), 2);
  });
});

test("usuarios: cambiar contraseña incrementa tokenVersion y actualiza updatedAt", async () => {
  await withRepo(async (repo, _db, clock) => {
    const admin = await repo.create({ email: "a@example.com", passwordHash: "old" });
    clock.now += 5000;
    assert.equal(await repo.changePassword(admin.id, "new"), true);
    assert.equal(await repo.changePassword(MISSING, "new"), false);
    assert.equal(await repo.changePassword("basura", "new"), false);
    await repo.incrementTokenVersion(admin.id);
    await repo.incrementTokenVersion("basura");

    const after = await repo.findByEmail("a@example.com");
    assert.equal(after?.passwordHash, "new");
    assert.equal(after?.tokenVersion, 2);
    assert.equal(after?.updatedAt.getTime(), clock.now);
    assert.equal(after?.createdAt.getTime(), clock.now - 5000);
  });
});

test("usuarios: gestión de admins (email, bloqueo, borrado) solo afecta cuentas admin", async () => {
  await withRepo(async (repo) => {
    const admin = await repo.create({ email: "a@example.com", passwordHash: "h" });
    const viewer = await repo.createViewer({
      username: "tv", passwordHash: "h", role: "viewer", adminId: admin.id, permissions: [{ type: "all" }],
    });

    assert.equal((await repo.updateAdminEmail(admin.id, " Nuevo@Example.com"))?.email, "nuevo@example.com");
    assert.equal(await repo.updateAdminEmail(viewer.id, "x@example.com"), null);
    assert.equal((await repo.setAdminBlocked(admin.id, true))?.isBlocked, true);
    assert.equal(await repo.setAdminBlocked(viewer.id, true), null);

    const admins = await repo.findAllAdmins();
    assert.equal(admins.length, 1);
    assert.equal(admins[0].passwordHash, "h");

    assert.equal(await repo.deleteAdmin(viewer.id), false);
    assert.equal(await repo.deleteAdmin(admin.id), true);
    assert.equal(await repo.countAdmins(), 0);
    // Igual que en Mongo, borrar el admin no arrastra a sus viewers.
    assert.equal((await repo.findAllViewersGlobal()).length, 1);
  });
});

test("usuarios: token de recuperación vigente se consume una sola vez y el vencido no sirve", async () => {
  await withRepo(async (repo, _db, clock) => {
    const admin = await repo.create({ email: "a@example.com", passwordHash: "h" });
    await repo.setPasswordResetToken(admin.id, "tok", new Date(clock.now + 60_000));

    assert.equal(await repo.findRoleByValidResetToken("tok"), "admin");
    assert.equal(await repo.findRoleByValidResetToken("otro"), null);

    const [first, second] = await Promise.all([repo.consumePasswordResetToken("tok"), repo.consumePasswordResetToken("tok")]);
    assert.equal(first?.id, admin.id);
    assert.equal(second, null);
    assert.equal(await repo.findRoleByValidResetToken("tok"), null);

    await repo.setPasswordResetToken(admin.id, "tok2", new Date(clock.now + 60_000));
    clock.now += 60_000;
    assert.equal(await repo.findRoleByValidResetToken("tok2"), null);
    assert.equal(await repo.consumePasswordResetToken("tok2"), null);
  });
});

test("usuarios: viewers quedan acotados a su admin propietario", async () => {
  await withRepo(async (repo) => {
    const a = await repo.create({ email: "a@example.com", passwordHash: "h" });
    const b = await repo.create({ email: "b@example.com", passwordHash: "h" });
    const viewer = await repo.createViewer({
      email: " Viewer@Example.com", username: " Pantalla", passwordHash: "vh", role: "viewer", adminId: a.id.toUpperCase(),
      permissions: [{ type: "group", value: "Core" }, { type: "monitor", value: "m1" }], isTvSessionEnabled: true,
    });
    await repo.createViewer({ username: "otro", passwordHash: "h", role: "viewer", adminId: b.id, permissions: [] });

    assert.equal(viewer.role, "viewer");
    assert.equal(viewer.adminId, a.id);
    assert.equal(viewer.email, "viewer@example.com");
    assert.equal(viewer.username, "Pantalla");
    assert.equal(viewer.isTvSessionEnabled, true);
    assert.deepEqual(viewer.permissions, [{ type: "group", value: "Core" }, { type: "monitor", value: "m1" }]);
    await assert.rejects(
      repo.createViewer({ username: "x", passwordHash: "h", role: "viewer", adminId: "basura", permissions: [] }),
      /adminId no es un ID válido/,
    );

    assert.deepEqual((await repo.findAllViewers(a.id)).map((v) => v.id), [viewer.id]);
    assert.equal((await repo.findAllViewers(a.id))[0].passwordHash, "");
    assert.deepEqual(await repo.findAllViewers("basura"), []);
    assert.equal((await repo.findAllViewersGlobal()).length, 2);
    assert.equal((await repo.findAllViewersGlobal())[0].passwordHash, "vh");

    assert.equal((await repo.findViewerById(a.id, viewer.id))?.id, viewer.id);
    assert.equal(await repo.findViewerById(b.id, viewer.id), null);
    assert.equal(await repo.findViewerById(a.id, a.id), null);

    const onlyTv = await repo.updateViewerPermissions(a.id, viewer.id, { permissions: undefined as never, isTvSessionEnabled: false });
    assert.equal(onlyTv?.isTvSessionEnabled, false);
    assert.equal(onlyTv?.permissions.length, 2);
    const updated = await repo.updateViewerPermissions(a.id, viewer.id, { permissions: [{ type: "all" }] });
    assert.deepEqual(updated?.permissions, [{ type: "all" }]);
    assert.equal(await repo.updateViewerPermissions(b.id, viewer.id, { permissions: [] }), null);

    assert.equal(await repo.deleteViewer(b.id, viewer.id), false);
    assert.equal(await repo.deleteViewer(a.id, viewer.id), true);
    assert.equal(await repo.findViewerById(a.id, viewer.id), null);
  });
});

test("usuarios: preferencias conservan claves legadas y resuelven nyanCatMode", async () => {
  await withRepo(async (repo, db) => {
    const admin = await repo.create({ email: "a@example.com", passwordHash: "h" });
    // Fila migrada desde Mongo con el booleano viejo y sin themeMode.
    db.run(`UPDATE users SET preferences = '{"nyanCatMode":true}' WHERE id = ?`, [admin.id]);
    assert.equal((await repo.findById(admin.id))?.preferences.themeMode, "nyancat");

    await repo.updatePreferences(admin.id, { themeMode: null });
    assert.equal((await repo.findById(admin.id))?.preferences.themeMode, null);
    await repo.updatePreferences(admin.id, { themeMode: "matrix" });
    assert.equal((await repo.findById(admin.id))?.preferences.themeMode, "matrix");
    const raw = db.get<{ preferences: string }>("SELECT preferences FROM users WHERE id = ?", [admin.id]);
    assert.deepEqual(JSON.parse(raw!.preferences), { nyanCatMode: true, themeMode: "matrix" });
  });
});

test("usuarios: purga total conserva solo la cuenta indicada", async () => {
  await withRepo(async (repo) => {
    const keep = await repo.create({ email: "keep@example.com", passwordHash: "h" });
    const other = await repo.create({ email: "other@example.com", passwordHash: "h" });
    await repo.createViewer({ username: "v1", passwordHash: "h", role: "viewer", adminId: keep.id, permissions: [] });
    await repo.createViewer({ username: "v2", passwordHash: "h", role: "viewer", adminId: other.id, permissions: [] });

    assert.deepEqual(await repo.deleteAllUsersExcept(keep.id), { deletedAdmins: 1, deletedViewers: 2 });
    assert.equal((await repo.findAllAdmins())[0].id, keep.id);
    assert.equal(await repo.countAdmins(), 1);
  });
});
