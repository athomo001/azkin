// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { openTestDb } from "../../../../test-support/sqlite-test-db";
import { SqliteDb } from "../sqlite-db";
import { SqliteFederatedInstanceRepository } from "./sqlite-federated-instance.repository";
import { SqliteFederatedMonitorLinkRepository } from "./sqlite-federated-monitor-link.repository";
import { SqliteFederationEnrollmentTokenRepository } from "./sqlite-federation-enrollment-token.repository";

const ADMIN = "507f1f77bcf86cd799439011";
const MONITOR = "507f1f77bcf86cd7994390aa";
const OTHER_MONITOR = "507f1f77bcf86cd7994390bb";

async function withDb(fn: (db: SqliteDb, clock: { now: number }) => Promise<void>): Promise<void> {
  const db = openTestDb();
  const clock = { now: Date.UTC(2026, 11, 11, 10, 0, 0) };
  try {
    await fn(db, clock);
  } finally {
    db.close();
  }
}

test("instancias federadas: alta, revocar, reactivar y cuota de activas", async () => {
  await withDb(async (db, clock) => {
    const repo = new SqliteFederatedInstanceRepository(db, () => clock.now);
    const a = await repo.create({ label: "Lima", remoteUrl: "https://lima", remoteSecretEncrypted: "enc1", createdById: ADMIN });
    clock.now += 1000;
    const b = await repo.create({ label: "Quito", remoteUrl: "https://quito", remoteSecretEncrypted: "enc2", createdById: ADMIN, status: "revoked" });
    assert.equal(a.status, "enrolled");
    assert.equal(a.revokedAt, null);
    assert.equal(a.lastSuccessfulSyncAt, null);
    assert.equal(a.notifiedDown, false);
    assert.deepEqual((await repo.findAll()).map((i) => i.id), [b.id, a.id]);
    assert.equal(await repo.countActive(), 1);

    const revoked = await repo.revoke(a.id);
    assert.equal(revoked?.status, "revoked");
    assert.equal(revoked?.revokedAt?.getTime(), clock.now);
    assert.equal(await repo.countActive(), 0);
    const back = await repo.reactivate(a.id.toUpperCase());
    assert.equal(back?.status, "enrolled");
    assert.equal(back?.revokedAt, null);
    assert.deepEqual((await repo.findAllActive()).map((i) => i.id), [a.id]);
    assert.equal(await repo.revoke("basura"), null);
  });
});

test("instancias federadas: sincronización, aviso de caída, secreto y borrado", async () => {
  await withDb(async (db, clock) => {
    const repo = new SqliteFederatedInstanceRepository(db, () => clock.now);
    const a = await repo.create({ label: "Lima", remoteUrl: "https://lima", remoteSecretEncrypted: "enc1", createdById: ADMIN });
    await repo.markSyncSuccess(a.id, new Date(clock.now + 5));
    await repo.setNotifiedDown(a.id, true);
    await repo.updateEncryptedSecret(a.id, "enc-nuevo");
    await repo.markSyncSuccess("basura", new Date());
    const after = await repo.findById(a.id);
    assert.equal(after?.lastSuccessfulSyncAt?.getTime(), clock.now + 5);
    assert.equal(after?.notifiedDown, true);
    assert.equal(after?.remoteSecretEncrypted, "enc-nuevo");
    assert.equal(await repo.delete(a.id), true);
    assert.equal(await repo.delete(a.id), false);
    assert.equal(await repo.findById(a.id), null);
  });
});

test("vínculos federados: alta idempotente, consultas y borrado por instancia", async () => {
  await withDb(async (db, clock) => {
    const instances = new SqliteFederatedInstanceRepository(db, () => clock.now);
    const repo = new SqliteFederatedMonitorLinkRepository(db, () => clock.now);
    const inst = await instances.create({ label: "Lima", remoteUrl: "https://lima", remoteSecretEncrypted: "e", createdById: ADMIN });
    const data = { localMonitorId: MONITOR, federatedInstanceId: inst.id, remoteMonitorId: "r1", remoteMonitorLabel: "Web Lima", createdById: ADMIN };

    const [first, second] = await Promise.all([repo.create(data), repo.create({ ...data, remoteMonitorLabel: "otro" })]);
    assert.equal(first.id, second.id);
    assert.equal(second.remoteMonitorLabel, "Web Lima");
    assert.equal(first.lastSyncedAt, null);
    clock.now += 1000;
    const other = await repo.create({ ...data, localMonitorId: OTHER_MONITOR });

    assert.deepEqual((await repo.findAll()).map((l) => l.id), [other.id, first.id]);
    assert.deepEqual((await repo.findByLocalMonitorId(MONITOR.toUpperCase())).map((l) => l.id), [first.id]);
    assert.deepEqual((await repo.findByFederatedInstanceId(inst.id)).map((l) => l.id), [first.id, other.id]);
    assert.deepEqual(await repo.findByLocalMonitorId("basura"), []);

    await repo.markSynced(first.id, new Date(clock.now));
    assert.equal((await repo.findById(first.id))?.lastSyncedAt?.getTime(), clock.now);
    assert.equal(await repo.delete(first.id), true);
    assert.equal(await repo.deleteByFederatedInstanceId(inst.id), 1);
    assert.equal(await repo.deleteByFederatedInstanceId("basura"), 0);
  });
});

test("tokens de enrolamiento: uso único y vencimiento", async () => {
  await withDb(async (db, clock) => {
    const repo = new SqliteFederationEnrollmentTokenRepository(db, () => clock.now);
    await repo.create({ tokenHash: "h1", createdById: ADMIN, expiresAt: new Date(clock.now + 60_000) });
    await repo.create({ tokenHash: "h2", createdById: ADMIN, expiresAt: new Date(clock.now + 60_000) });

    const [a, b] = await Promise.all([repo.consumeValid("h1"), repo.consumeValid("h1")]);
    assert.deepEqual(a, { createdById: ADMIN });
    assert.equal(b, null);
    assert.equal(await repo.consumeValid("nada"), null);

    clock.now += 60_000;
    assert.equal(await repo.consumeValid("h2"), null);
  });
});
