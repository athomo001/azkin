// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { openTestDb } from "../../../../test-support/sqlite-test-db";
import { SqliteDb } from "../sqlite-db";
import { SqliteMonitorDebugTraceRepository } from "./sqlite-monitor-debug-trace.repository";
import { IMonitorDebugTrace } from "../../../../domain/entities/monitor-debug-trace";

const MONITOR = "507f1f77bcf86cd7994390aa";
const OTHER = "507f1f77bcf86cd7994390bb";
const T0 = Date.UTC(2026, 11, 11, 10, 0, 0);

function trace(monitorId: string, ts: number, overrides: Partial<IMonitorDebugTrace> = {}): IMonitorDebugTrace {
  return {
    monitorId,
    timestamp: new Date(ts),
    trigger: "scheduled",
    durationMs: 12.4,
    context: {
      monitorName: "Web", type: "http", target: "https://example.com", interval: 60, retries: 0, retryInterval: 60,
      ignoreTls: false, sameHostAsAzkin: false, keyword: null, keywordMethod: null, retryAttempt: 0, reason: "normal", previousStatus: "UP",
    },
    result: { ok: true, ping: 12, msg: "200", errorCode: null, detail: { status: 200 } },
    network: { checked: false, localNetworkDown: false },
    decision: { status: "UP", rule: "respuesta 2xx", nextDelaySeconds: 60 },
    alert: { wouldNotify: false, eventType: null, channels: 0, suppressedBy: null },
    ...overrides,
  };
}

async function withDb(fn: (db: SqliteDb) => Promise<void>): Promise<void> {
  const db = openTestDb();
  try {
    await fn(db);
  } finally {
    db.close();
  }
}

test("trazas: guardar y leer ida y vuelta, más recientes primero y paginación hacia atrás", async () => {
  await withDb(async (db) => {
    const repo = new SqliteMonitorDebugTraceRepository(db);
    for (let i = 0; i < 5; i++) await repo.save(trace(MONITOR.toUpperCase(), T0 + i * 1000));
    await repo.save(trace(OTHER, T0));
    await repo.save(trace("basura", T0));

    const all = await repo.list(MONITOR, { limit: 10 });
    assert.equal(all.length, 5);
    assert.deepEqual(all.map((t) => t.timestamp.getTime()), [4, 3, 2, 1, 0].map((i) => T0 + i * 1000));
    const { id, ...rest } = all[4];
    assert.match(id!, /^\d+$/);
    assert.deepEqual(rest, { ...trace(MONITOR, T0), durationMs: 12 });

    assert.deepEqual((await repo.list(MONITOR, { limit: 2, before: new Date(T0 + 3000) })).map((t) => t.timestamp.getTime()), [T0 + 2000, T0 + 1000]);
    assert.deepEqual((await repo.list(MONITOR, { limit: 10, from: new Date(T0 + 1000), to: new Date(T0 + 2000) })).length, 2);
    assert.deepEqual(await repo.list("basura", { limit: 10 }), []);
  });
});

test("trazas: el streaming recorre en orden, por páginas, sin perder trazas con el mismo instante", async () => {
  await withDb(async (db) => {
    const repo = new SqliteMonitorDebugTraceRepository(db);
    // 1.200 trazas, de a 3 por instante: cruza varias páginas de 500 con empates de ts.
    for (let i = 0; i < 1200; i++) await repo.save(trace(MONITOR, T0 + Math.floor(i / 3) * 1000, { durationMs: i }));
    const seen: number[] = [];
    for await (const t of repo.stream(MONITOR, {})) seen.push(t.durationMs);
    assert.deepEqual(seen, Array.from({ length: 1200 }, (_, i) => i));

    let ranged = 0;
    for await (const t of repo.stream(MONITOR, { from: new Date(T0 + 10_000), to: new Date(T0 + 19_000) })) {
      assert.ok(t.timestamp.getTime() >= T0 + 10_000);
      ranged++;
    }
    assert.equal(ranged, 30);
    for await (const _ of repo.stream("basura", {})) assert.fail("no debería devolver nada");
  });
});

test("trazas: contar y borrar por monitor, rango o todas", async () => {
  await withDb(async (db) => {
    const repo = new SqliteMonitorDebugTraceRepository(db);
    for (let i = 0; i < 4; i++) await repo.save(trace(MONITOR, T0 + i * 1000));
    for (let i = 0; i < 3; i++) await repo.save(trace(OTHER, T0 + i * 1000));

    assert.equal(await repo.count(null), 7);
    assert.equal(await repo.count(MONITOR), 4);
    assert.equal(await repo.count(MONITOR, { from: new Date(T0 + 2000) }), 2);
    assert.equal(await repo.count("basura"), 0);

    assert.equal(await repo.deleteRange(MONITOR, { to: new Date(T0 + 1000) }), 2);
    assert.equal(await repo.deleteRange("basura"), 0);
    assert.equal(await repo.count(MONITOR), 2);
    assert.equal(await repo.deleteRange(null), 5);
  });
});

test("trazas: el tope por monitor descarta las más viejas", async () => {
  await withDb(async (db) => {
    const repo = new SqliteMonitorDebugTraceRepository(db, 10, 5);
    for (let i = 0; i < 25; i++) await repo.save(trace(MONITOR, T0 + i * 1000));
    await repo.save(trace(OTHER, T0));
    assert.equal(await repo.count(MONITOR), 10);
    const oldest = (await repo.list(MONITOR, { limit: 100 })).at(-1);
    assert.equal(oldest?.timestamp.getTime(), T0 + 15_000);
    assert.equal(await repo.count(OTHER), 1);
  });
});
