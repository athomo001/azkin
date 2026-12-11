// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { openTestDb } from "../../../../test-support/sqlite-test-db";
import { SqliteDb } from "../sqlite-db";
import { SqliteAuditLogRepository } from "./sqlite-audit-log.repository";

const ADMIN = "507f1f77bcf86cd799439011";
const OTHER = "507f1f77bcf86cd799439012";
const MONITOR = "507f1f77bcf86cd7994390aa";
const CHANNEL = "507f1f77bcf86cd7994390bb";
const OTHER_CHANNEL = "507f1f77bcf86cd7994390cc";

async function withRepo(fn: (repo: SqliteAuditLogRepository, db: SqliteDb, clock: { now: number }) => Promise<void>): Promise<void> {
  const db = openTestDb();
  const clock = { now: Date.UTC(2026, 11, 11, 10, 0, 0) };
  try {
    await fn(new SqliteAuditLogRepository(db, () => clock.now), db, clock);
  } finally {
    db.close();
  }
}

test("auditoría: registrar conserva targetIds en orden y metadata", async () => {
  await withRepo(async (repo) => {
    const log = await repo.record({
      actorId: ADMIN.toUpperCase(), action: "MONITORS_BULK_DELETE", targetType: "monitor",
      targetIds: ["c", "a", "b"], metadata: { count: 3, nested: { ok: true } },
    });
    assert.match(log.id, /^[0-9a-f]{24}$/);
    assert.equal(log.actorId, ADMIN);
    assert.deepEqual(log.targetIds, ["c", "a", "b"]);
    assert.deepEqual(log.metadata, { count: 3, nested: { ok: true } });

    const anonymous = await repo.record({ actorId: null, action: "LOGIN_FAILED", targetType: "user" });
    assert.equal(anonymous.actorId, null);
    assert.deepEqual(anonymous.targetIds, []);
    assert.deepEqual(anonymous.metadata, {});
    await assert.rejects(repo.record({ actorId: "x", action: "A", targetType: "t" }), /actorId no es un ID válido/);
  });
});

test("auditoría: listados de lo más nuevo a lo más viejo, por actor y con límite", async () => {
  await withRepo(async (repo, _db, clock) => {
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      ids.push((await repo.record({ actorId: i % 2 === 0 ? ADMIN : OTHER, action: `A${i}`, targetType: "t" })).id);
      clock.now += 1000;
    }
    assert.deepEqual((await repo.listAll()).map((l) => l.id), [...ids].reverse());
    assert.deepEqual((await repo.listAll(2)).map((l) => l.id), [ids[3], ids[2]]);
    assert.deepEqual((await repo.listRecent(ADMIN)).map((l) => l.id), [ids[2], ids[0]]);
    assert.deepEqual((await repo.listRecent(OTHER, 1)).map((l) => l.id), [ids[3]]);
    assert.deepEqual(await repo.listRecent("basura"), []);
  });
});

test("auditoría: último aviso de incidente por monitor y canal", async () => {
  await withRepo(async (repo, _db, clock) => {
    assert.equal(await repo.findLastIncidentAlert(MONITOR, CHANNEL), null);
    const alert = (event: string, channel = CHANNEL, monitorId = MONITOR) => {
      clock.now += 1000;
      return repo.record({ actorId: null, action: "ALERT_SENT", targetType: "notification", targetIds: [channel], metadata: { monitorId, alertEvent: event } });
    };
    await alert("DOWN");
    await alert("SSL_EXPIRING");
    assert.equal(await repo.findLastIncidentAlert(MONITOR, CHANNEL), "DOWN");
    await alert("RECOVERED");
    await alert("DEGRADED", OTHER_CHANNEL);
    await alert("DOWN", CHANNEL, "507f1f77bcf86cd799439099");
    await repo.record({ actorId: null, action: "X", targetType: "monitor", targetIds: [CHANNEL], metadata: { monitorId: MONITOR, alertEvent: "DOWN" } });
    assert.equal(await repo.findLastIncidentAlert(MONITOR, CHANNEL), "RECOVERED");
    assert.equal(await repo.findLastIncidentAlert(MONITOR, OTHER_CHANNEL), "DEGRADED");
  });
});

test("auditoría: purga por antigüedad y total borran también los targets", async () => {
  await withRepo(async (repo, db, clock) => {
    const start = clock.now;
    for (let i = 0; i < 5; i++) {
      await repo.record({ actorId: null, action: "A", targetType: "t", targetIds: ["x", "y"] });
      clock.now += 1000;
    }
    assert.equal(await repo.deleteOlderThan(new Date(start + 3000)), 3);
    assert.equal((await repo.listAll()).length, 2);
    assert.equal(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM audit_log_targets")!.n, 4);
    assert.equal(await repo.deleteAll(), 2);
    assert.equal(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM audit_log_targets")!.n, 0);
  });
});
