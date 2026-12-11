// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { openTestDb } from "../../../../test-support/sqlite-test-db";
import { SqliteDb } from "../sqlite-db";
import { SqliteAuthSessionRepository } from "./sqlite-auth-session.repository";
import { SqliteAttemptThrottleRepository } from "./sqlite-attempt-throttle.repository";
import { AttemptPolicy } from "../../../../application/ports/repositories/attempt-throttle-repository";

const USER = "507f1f77bcf86cd799439011";
const OTHER_USER = "507f1f77bcf86cd799439012";
const HOUR = 3_600_000;

async function withDb(fn: (db: SqliteDb, clock: { now: number }) => Promise<void>): Promise<void> {
  const db = openTestDb();
  const clock = { now: Date.UTC(2026, 11, 11, 10, 0, 0) };
  try {
    await fn(db, clock);
  } finally {
    db.close();
  }
}

// ── Sesiones ────────────────────────────────────────────────────────────────────────────────

test("sesiones: crear y leer solo mientras no venzan", async () => {
  await withDb(async (db, clock) => {
    const repo = new SqliteAuthSessionRepository(db, () => clock.now);
    const session = await repo.create({ userId: USER, currentJti: "j1", expiresAt: new Date(clock.now + HOUR), userAgent: "UA", ip: null });
    assert.ok(session);
    assert.equal(session.userId, USER);
    assert.equal(session.currentJti, "j1");
    assert.equal(session.previousJti, null);
    assert.equal(session.rotatedAt, null);
    assert.equal(session.lastUsedAt.getTime(), clock.now);
    assert.equal(session.userAgent, "UA");
    assert.equal(session.ip, null);

    assert.equal((await repo.findActiveById(session.id))?.id, session.id);
    assert.equal(await repo.findActiveById("basura"), null);
    clock.now += HOUR;
    assert.equal(await repo.findActiveById(session.id), null);
  });
});

test("sesiones: un refresh token anterior a las sesiones se canjea una sola vez", async () => {
  await withDb(async (db, clock) => {
    const repo = new SqliteAuthSessionRepository(db, () => clock.now);
    const data = { userId: USER, currentJti: "j1", expiresAt: new Date(clock.now + HOUR), userAgent: null, ip: "10.0.0.1", legacyTokenHash: "legacy" };
    const [first, second] = await Promise.all([repo.create(data), repo.create({ ...data, currentJti: "j2" })]);
    assert.ok(first);
    assert.equal(second, null);
    assert.equal((await repo.findActiveByLegacyTokenHash("legacy"))?.id, first.id);
    assert.equal(await repo.findActiveByLegacyTokenHash("otro"), null);

    // Las sesiones sin hash legado no chocan entre sí.
    const plain = { userId: USER, currentJti: "j", expiresAt: new Date(clock.now + HOUR), userAgent: null, ip: null };
    assert.ok(await repo.create(plain));
    assert.ok(await repo.create(plain));
  });
});

test("sesiones: rotación atómica, solo con el jti vigente y sesión no vencida", async () => {
  await withDb(async (db, clock) => {
    const repo = new SqliteAuthSessionRepository(db, () => clock.now);
    const session = (await repo.create({ userId: USER, currentJti: "j1", expiresAt: new Date(clock.now + HOUR), userAgent: null, ip: null }))!;
    clock.now += 1000;
    const newExpiry = new Date(clock.now + 2 * HOUR);

    const results = await Promise.all([repo.rotate(session.id, "j1", "j2", newExpiry), repo.rotate(session.id, "j1", "j3", newExpiry)]);
    const rotated = results.filter((r) => r !== null);
    assert.equal(rotated.length, 1);
    assert.equal(rotated[0]!.currentJti, "j2");
    assert.equal(rotated[0]!.previousJti, "j1");
    assert.equal(rotated[0]!.rotatedAt?.getTime(), clock.now);
    assert.equal(rotated[0]!.lastUsedAt.getTime(), clock.now);
    assert.equal(rotated[0]!.expiresAt.getTime(), newExpiry.getTime());

    // Reuso del jti ya reemplazado: no rota.
    assert.equal(await repo.rotate(session.id, "j1", "j9", newExpiry), null);
    assert.equal(await repo.rotate("basura", "j2", "j9", newExpiry), null);
    clock.now = newExpiry.getTime();
    assert.equal(await repo.rotate(session.id, "j2", "j9", newExpiry), null);
  });
});

test("sesiones: borrar una y todas las de un usuario", async () => {
  await withDb(async (db, clock) => {
    const repo = new SqliteAuthSessionRepository(db, () => clock.now);
    const base = { currentJti: "j", expiresAt: new Date(clock.now + HOUR), userAgent: null, ip: null };
    const a = (await repo.create({ ...base, userId: USER }))!;
    await repo.create({ ...base, userId: USER });
    const other = (await repo.create({ ...base, userId: OTHER_USER }))!;

    await repo.delete(a.id);
    await repo.delete("basura");
    assert.equal(await repo.findActiveById(a.id), null);
    assert.equal(await repo.deleteAllForUser(USER.toUpperCase()), 1);
    assert.equal(await repo.deleteAllForUser("basura"), 0);
    assert.ok(await repo.findActiveById(other.id));
  });
});

// ── Contador de intentos ────────────────────────────────────────────────────────────────────

const POLICY: AttemptPolicy = { freeAttempts: 3, baseLockMs: 1000, maxLockMs: 8000, resetAfterMs: HOUR };

test("intentos: los libres pasan y después la espera se duplica hasta el tope", async () => {
  await withDb(async (db, clock) => {
    const repo = new SqliteAttemptThrottleRepository(db);
    const at = () => new Date(clock.now);
    for (let i = 0; i < 3; i++) assert.deepEqual(await repo.consume("login:a", POLICY, at()), { allowed: true });
    // El cuarto pasa pero deja la clave bloqueada 1 s.
    assert.deepEqual(await repo.consume("login:a", POLICY, at()), { allowed: true });
    assert.deepEqual(await repo.consume("login:a", POLICY, at()), { allowed: false, retryAfterMs: 1000 });

    const expectedLocks = [2000, 4000, 8000, 8000];
    for (const lock of expectedLocks) {
      clock.now += 60_000;
      assert.deepEqual(await repo.consume("login:a", POLICY, at()), { allowed: true });
      clock.now += 500;
      assert.deepEqual(await repo.consume("login:a", POLICY, at()), { allowed: false, retryAfterMs: Math.max(lock - 500, 1000) });
    }
    // Otra clave no se ve afectada.
    assert.deepEqual(await repo.consume("login:b", POLICY, at()), { allowed: true });
  });
});

test("intentos: reset y fila vencida vuelven a contar desde cero", async () => {
  await withDb(async (db, clock) => {
    const repo = new SqliteAttemptThrottleRepository(db);
    const at = () => new Date(clock.now);
    for (let i = 0; i < 4; i++) await repo.consume("k", POLICY, at());
    assert.equal((await repo.consume("k", POLICY, at())).allowed, false);

    await repo.reset("k");
    for (let i = 0; i < 4; i++) assert.equal((await repo.consume("k", POLICY, at())).allowed, true);
    assert.equal((await repo.consume("k", POLICY, at())).allowed, false);

    // Sin intentos durante resetAfterMs: la fila vencida (aún no purgada) se trata como nueva.
    clock.now += HOUR + 1;
    for (let i = 0; i < 4; i++) assert.equal((await repo.consume("k", POLICY, at())).allowed, true);
    assert.equal(db.get<{ attempts: number }>("SELECT attempts FROM attempt_throttles WHERE key = 'k'")!.attempts, 4);
  });
});

test("intentos: una ráfaga de 50 en paralelo deja pasar exactamente los libres más uno", async () => {
  await withDb(async (db, clock) => {
    const repo = new SqliteAttemptThrottleRepository(db);
    const now = new Date(clock.now);
    const results = await Promise.all(Array.from({ length: 50 }, () => repo.consume("burst", POLICY, now)));
    assert.equal(results.filter((r) => r.allowed).length, POLICY.freeAttempts + 1);
  });
});

test("intentos: base de espera cero no produce NaN con muchos intentos", async () => {
  await withDb(async (db, clock) => {
    const repo = new SqliteAttemptThrottleRepository(db);
    const policy = { freeAttempts: 0, baseLockMs: 0, maxLockMs: 1000, resetAfterMs: HOUR };
    for (let i = 0; i < 2000; i++) assert.equal((await repo.consume("z", policy, new Date(clock.now))).allowed, true);
  });
});
