// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { PromoteViewerToAdminUseCase } from "./promote-viewer-to-admin.usecase";
import { SqliteUserRepository } from "../../../infrastructure/persistence/sqlite/repositories/sqlite-user.repository";
import { IAuditLogRepository, RecordAuditLogData } from "../../ports/repositories/audit-log-repository";
import { EmailTakenError, NotFoundError, ValidationError } from "../../../domain/errors/domain-error";
import { openTestDb } from "../../../test-support/sqlite-test-db";
import { stub } from "../../../test-support/stub";

function makeAuditSpy(): { auditLog: IAuditLogRepository; actions: RecordAuditLogData[] } {
  const actions: RecordAuditLogData[] = [];
  const auditLog = stub<IAuditLogRepository>({
    record: async (data) => {
      actions.push(data);
      return { id: "log-1", targetIds: data.targetIds ?? [], metadata: data.metadata ?? {}, createdAt: new Date(), ...data } as never;
    },
    listRecent: async () => [],
    listAll: async () => [],
    deleteAll: async () => 0,
  });
  return { auditLog, actions };
}

test("PromoteViewerToAdminUseCase promueve viewer a admin, limpia permisos/TV, incrementa tokenVersion y cierra sesiones", async () => {
  const db = openTestDb();
  try {
    const users = new SqliteUserRepository(db);
    const admin = await users.create({ email: "owner@azkin.test", passwordHash: bcrypt.hashSync("Secret123456", 4) });
    const otherAdmin = await users.create({ email: "other@azkin.test", passwordHash: bcrypt.hashSync("Secret123456", 4) });
    const viewer = await users.createViewer({
      username: "tv_ops",
      email: "ops@azkin.test",
      passwordHash: bcrypt.hashSync("Viewer123", 4),
      role: "viewer",
      adminId: admin.id,
      permissions: [{ type: "group", value: "CDC" }],
      isTvSessionEnabled: true,
    });
    const noEmailViewer = await users.createViewer({
      username: "tv_sin_mail",
      passwordHash: bcrypt.hashSync("Viewer123", 4),
      role: "viewer",
      adminId: admin.id,
      permissions: [{ type: "all" }],
    });

    const endedSessions: string[] = [];
    const { auditLog, actions } = makeAuditSpy();
    const useCase = new PromoteViewerToAdminUseCase(users, auditLog, {
      endAll: async (userId) => {
        endedSessions.push(userId);
        return 1;
      },
    });

    // Otro admin no puede promover un viewer que no le pertenece.
    await assert.rejects(useCase.execute({ actorId: otherAdmin.id, id: viewer.id }), NotFoundError);

    // Un viewer sin correo exige indicar uno.
    await assert.rejects(useCase.execute({ actorId: admin.id, id: noEmailViewer.id }), ValidationError);

    // No permite tomar el correo de otra cuenta.
    await assert.rejects(
      useCase.execute({ actorId: admin.id, id: noEmailViewer.id, email: "other@azkin.test" }),
      EmailTakenError,
    );

    const promoted = await useCase.execute({ actorId: admin.id, id: viewer.id });
    assert.equal(promoted.role, "admin");
    assert.equal(promoted.email, "ops@azkin.test");
    assert.equal(promoted.adminId, undefined);
    assert.deepEqual(promoted.permissions, []);
    assert.equal(promoted.isTvSessionEnabled, false);
    assert.equal(promoted.tokenVersion, 1);
    assert.deepEqual(endedSessions, [viewer.id]);
    assert.equal(actions[0].action, "VIEWER_PROMOTE_ADMIN");

    const admins = await users.findAllAdmins();
    assert.ok(admins.some((a) => a.id === viewer.id));
    assert.equal((await users.findAllViewers(admin.id)).length, 1);
  } finally {
    db.close();
  }
});
