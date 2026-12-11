// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { openTestDb } from "../../../../test-support/sqlite-test-db";
import { SqliteDb } from "../sqlite-db";
import {
  SqliteAppSmtpSettingsRepository,
  SqliteFederationSettingsRepository,
  SqliteMonitoringEngineSettingsRepository,
  SqliteThemeModeSettingsRepository,
} from "./sqlite-settings.repositories";
import { SqliteInstanceIdentityRepository } from "./sqlite-instance-identity.repository";

const ADMIN = "507f1f77bcf86cd799439011";
const OTHER_ADMIN = "507f1f77bcf86cd799439012";
const CHANNEL = "507f1f77bcf86cd799439099";

async function withDb(fn: (db: SqliteDb, clock: { now: number }) => Promise<void>): Promise<void> {
  const db = openTestDb();
  const clock = { now: Date.UTC(2026, 11, 11, 10, 0, 0) };
  try {
    await fn(db, clock);
  } finally {
    db.close();
  }
}

test("SMTP de aplicación: sin fila devuelve null; upsert crea y luego actualiza la misma fila", async () => {
  await withDb(async (db, clock) => {
    const repo = new SqliteAppSmtpSettingsRepository(db, () => clock.now);
    assert.equal(await repo.getActive(), null);

    const created = await repo.upsert({ notificationChannelId: CHANNEL.toUpperCase(), updatedById: ADMIN });
    assert.deepEqual(created, {
      id: "000000000000000000000002",
      notificationChannelId: CHANNEL,
      updatedAt: new Date(clock.now),
      updatedById: ADMIN,
    });

    clock.now += 60_000;
    const updated = await repo.upsert({ notificationChannelId: null, updatedById: OTHER_ADMIN });
    assert.equal(updated.notificationChannelId, null);
    assert.equal(updated.updatedById, OTHER_ADMIN);
    assert.equal(updated.updatedAt.getTime(), clock.now);
    assert.deepEqual(await repo.getActive(), updated);
    assert.equal(db.get<{ n: number }>("SELECT count(*) AS n FROM app_smtp_settings")?.n, 1);
  });
});

test("SMTP de aplicación: un ID mal formado se rechaza en vez de guardarse", async () => {
  await withDb(async (db) => {
    const repo = new SqliteAppSmtpSettingsRepository(db);
    await assert.rejects(repo.upsert({ notificationChannelId: "no-es-id", updatedById: ADMIN }), /notificationChannelId no es un ID válido/);
  });
});

test("motor de monitoreo: guarda y vuelve a null cada override", async () => {
  await withDb(async (db) => {
    const repo = new SqliteMonitoringEngineSettingsRepository(db);
    const saved = await repo.upsert({
      degradedLatencyMs: 3000,
      acceleratedIntervalSeconds: 20,
      flapThreshold: 5,
      flapWindowSeconds: 600,
      updatedById: ADMIN,
    });
    assert.equal(saved.id, "000000000000000000000003");
    assert.equal(saved.degradedLatencyMs, 3000);
    assert.equal(saved.flapWindowSeconds, 600);

    const cleared = await repo.upsert({
      degradedLatencyMs: null,
      acceleratedIntervalSeconds: null,
      flapThreshold: null,
      flapWindowSeconds: null,
      updatedById: ADMIN,
    });
    assert.deepEqual(
      [cleared.degradedLatencyMs, cleared.acceleratedIntervalSeconds, cleared.flapThreshold, cleared.flapWindowSeconds],
      [null, null, null, null],
    );
  });
});

test("federación: ownUrl ausente se devuelve como undefined", async () => {
  await withDb(async (db) => {
    const repo = new SqliteFederationSettingsRepository(db);
    const saved = await repo.upsert({ ownUrl: "https://azkin.example.com", updatedById: ADMIN });
    assert.equal(saved.id, "000000000000000000000004");
    assert.equal(saved.ownUrl, "https://azkin.example.com");

    db.run("UPDATE federation_settings SET own_url = NULL");
    assert.equal((await repo.getActive())?.ownUrl, undefined);
  });
});

test("modos temáticos: la lista se guarda como JSON y se lee igual", async () => {
  await withDb(async (db) => {
    const repo = new SqliteThemeModeSettingsRepository(db);
    assert.deepEqual((await repo.upsert({ disabledModeIds: ["nyan", "matrix"], updatedById: ADMIN })).disabledModeIds, ["nyan", "matrix"]);
    assert.deepEqual((await repo.upsert({ disabledModeIds: [], updatedById: ADMIN })).disabledModeIds, []);
    assert.equal((await repo.getActive())?.id, "000000000000000000000005");
  });
});

test("identidad de instancia: se crea una vez y el instanceId no cambia", async () => {
  await withDb(async (db, clock) => {
    const repo = new SqliteInstanceIdentityRepository(db, () => clock.now);
    assert.equal(await repo.findCurrent(), null);

    const first = await repo.getOrCreate(() => "primera");
    assert.equal(first.id, "000000000000000000000006");
    assert.equal(first.instanceId, "primera");
    assert.equal(first.sponsorButtonUnlocked, false);
    assert.equal(first.unlockFailedAttempts, 0);
    assert.equal(first.sponsorUnlockedAt, null);

    clock.now += 1000;
    const again = await repo.getOrCreate(() => "segunda");
    assert.equal(again.instanceId, "primera");
    assert.equal(again.createdAt.getTime(), first.createdAt.getTime());
  });
});

test("identidad de instancia: intentos fallidos y desbloqueo del sponsor", async () => {
  await withDb(async (db, clock) => {
    const repo = new SqliteInstanceIdentityRepository(db, () => clock.now);
    await assert.rejects(
      repo.recordFailedUnlockAttempt({ failedAttempts: 1, lockedUntil: new Date(0), attemptedAt: new Date(0) }),
      /No existe identidad/,
    );
    await repo.getOrCreate(() => "inst");

    const lockedUntil = new Date(clock.now + 15 * 60_000);
    const failed = await repo.recordFailedUnlockAttempt({ failedAttempts: 3, lockedUntil, attemptedAt: new Date(clock.now) });
    assert.equal(failed.unlockFailedAttempts, 3);
    assert.equal(failed.unlockLockedUntil?.getTime(), lockedUntil.getTime());

    const unlockedAt = new Date(clock.now + 1000);
    const unlocked = await repo.markSponsorUnlocked({
      version: "2.0.0",
      fingerprint: "fp",
      unlockedAt,
      proofOriginId: "origin",
      proofToken: "token",
    });
    assert.equal(unlocked.sponsorButtonUnlocked, true);
    assert.equal(unlocked.sponsorUnlockedAt?.getTime(), unlockedAt.getTime());
    assert.equal(unlocked.sponsorUnlockVersion, "2.0.0");
    assert.equal(unlocked.unlockFailedAttempts, 0);
    assert.equal(unlocked.unlockLockedUntil, null);
    assert.equal(unlocked.lastUnlockAttemptAt?.getTime(), clock.now);
    assert.deepEqual(await repo.findCurrent(), unlocked);
  });
});
