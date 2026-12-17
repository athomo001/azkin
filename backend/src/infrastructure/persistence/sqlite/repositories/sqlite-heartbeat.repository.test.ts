// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { openTestDb } from "../../../../test-support/sqlite-test-db";
import { SqliteDb } from "../sqlite-db";
import { SqliteHeartbeatRepository } from "./sqlite-heartbeat.repository";
import { IHeartbeat } from "../../../../domain/entities/heartbeat";
import { MonitorStatus } from "../../../../domain/value-objects/monitor-status";
import { computeAvailabilityStats } from "../../../../application/services/availability-report-calculator";

const A = "507f1f77bcf86cd7994390aa";
const B = "507f1f77bcf86cd7994390bb";
const NEVER = "507f1f77bcf86cd7994390cc";
const NOW = Date.UTC(2026, 11, 11, 12, 0, 0);
const MIN = 60_000;
const HOUR = 60 * MIN;

function beat(monitorId: string, ts: number, status: MonitorStatus, overrides: Partial<IHeartbeat> = {}): IHeartbeat {
  return { monitorId, timestamp: new Date(ts), status, ping: status === MonitorStatus.DOWN ? null : 20, msg: status === MonitorStatus.UP ? "200 - OK" : "timeout", ...overrides };
}

async function withRepo(fn: (repo: SqliteHeartbeatRepository, db: SqliteDb, clock: { now: number }) => Promise<void>): Promise<void> {
  const db = openTestDb();
  const clock = { now: NOW };
  try {
    await fn(new SqliteHeartbeatRepository(db, () => clock.now), db, clock);
  } finally {
    db.close();
  }
}

test("heartbeats: guardar ida y vuelta con todos los campos, y una serie por monitor", async () => {
  await withRepo(async (repo, db) => {
    await repo.save(beat(A.toUpperCase(), NOW - MIN, MonitorStatus.UP, {
      ping: 12.6, certExpiry: 30, certExpiryAt: new Date(NOW + 30 * 24 * HOUR), domainExpiry: 200, edgeProtection: "Akamai", isLocalNetworkDown: true, debug: true, errorCode: "TLS",
    }));
    await repo.save(beat(A, NOW - 30_000, MonitorStatus.DOWN));
    const [first, second] = await repo.findLast24h(A);
    assert.deepEqual(first, {
      monitorId: A, timestamp: new Date(NOW - MIN), status: MonitorStatus.UP, ping: 13, msg: "200 - OK", certExpiry: 30,
      certExpiryAt: new Date(NOW + 30 * 24 * HOUR), domainExpiry: 200, edgeProtection: "Akamai", isLocalNetworkDown: true, debug: true, errorCode: "TLS",
    });
    assert.equal(second.status, MonitorStatus.DOWN);
    assert.equal(second.certExpiryAt, null);
    assert.equal(second.isLocalNetworkDown, false);
    assert.equal(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM series")!.n, 1);
    await assert.rejects(repo.save(beat("basura", NOW, MonitorStatus.UP)), /no es un ID válido/);
  });
});

test("heartbeats: dos en el mismo milisegundo no se pierden (el segundo se corre 1 ms)", async () => {
  await withRepo(async (repo) => {
    await Promise.all([repo.save(beat(A, NOW, MonitorStatus.UP)), repo.save(beat(A, NOW, MonitorStatus.DOWN)), repo.save(beat(A, NOW, MonitorStatus.UP))]);
    const beats = await repo.findSince(A, null);
    assert.deepEqual(beats.map((b) => b.timestamp.getTime()), [NOW, NOW + 1, NOW + 2]);
  });
});

test("heartbeats: historial por duración, desde un cursor y para varios monitores", async () => {
  await withRepo(async (repo) => {
    for (let i = 0; i < 5; i++) await repo.save(beat(A, NOW - (5 - i) * HOUR, MonitorStatus.UP));
    await repo.save(beat(B, NOW - 90 * MIN, MonitorStatus.DOWN));
    await repo.save(beat(A, NOW - 30 * 24 * HOUR, MonitorStatus.UP));

    assert.equal((await repo.findHistory(A, 2 * HOUR)).length, 2);
    assert.equal((await repo.findHistory(A, -5)).length, 0);
    assert.equal((await repo.findLast24h(A)).length, 5);
    assert.deepEqual(await repo.findHistory("basura", HOUR), []);

    const since = await repo.findSince(A, new Date(NOW - 3 * HOUR));
    assert.deepEqual(since.map((b) => b.timestamp.getTime()), [NOW - 2 * HOUR, NOW - HOUR]);
    assert.equal((await repo.findSince(A, null)).length, 6);
    assert.deepEqual((await repo.findSince(A, null, 2)).map((b) => b.timestamp.getTime()), [NOW - 30 * 24 * HOUR, NOW - 5 * HOUR]);

    const multi = await repo.findHistoryForMonitors([A, B, "basura", A], 2 * HOUR);
    assert.deepEqual(multi.map((b) => [b.monitorId, b.timestamp.getTime()]), [[A, NOW - HOUR], [B, NOW - 90 * MIN], [A, NOW - 2 * HOUR]]);
    assert.deepEqual(await repo.findHistoryForMonitors(["basura"], HOUR), []);

    const events = await repo.findLastEventsForMonitors([A, B], 2);
    assert.deepEqual(events, [
      { monitorId: A, timestamp: new Date(NOW - HOUR), status: MonitorStatus.UP, ping: 20, msg: "200 - OK", errorCode: null, debug: false },
      { monitorId: B, timestamp: new Date(NOW - 90 * MIN), status: MonitorStatus.DOWN, ping: null, msg: "timeout", errorCode: null, debug: false },
    ]);
  });
});

test("heartbeats: resumen con último estado y uptime 24 h (sin mantenimiento, pendientes ni debug)", async () => {
  await withRepo(async (repo) => {
    // A: 2 UP, 1 DEGRADED, 1 DOWN cuentan; MAINTENANCE, PENDING y debug quedan fuera; uno de hace 2 días también.
    await repo.save(beat(A, NOW - 2 * 24 * HOUR, MonitorStatus.DOWN));
    await repo.save(beat(A, NOW - 6 * HOUR, MonitorStatus.UP));
    await repo.save(beat(A, NOW - 5 * HOUR, MonitorStatus.UP));
    await repo.save(beat(A, NOW - 4 * HOUR, MonitorStatus.DEGRADED));
    await repo.save(beat(A, NOW - 3 * HOUR, MonitorStatus.MAINTENANCE));
    await repo.save(beat(A, NOW - 2 * HOUR, MonitorStatus.PENDING));
    await repo.save(beat(A, NOW - 90 * MIN, MonitorStatus.DOWN, { debug: true }));
    await repo.save(beat(A, NOW - HOUR, MonitorStatus.DOWN, { msg: "502 Bad Gateway", certExpiry: 10, domainExpiry: 99, edgeProtection: "Cloudflare" }));
    // B: último beat de hace 2 días → uptime sin datos recientes = 1.
    await repo.save(beat(B, NOW - 2 * 24 * HOUR, MonitorStatus.UP));

    const summaries = await repo.getSummaries([A.toUpperCase(), B, NEVER, "basura"]);
    assert.deepEqual(Object.keys(summaries).sort(), [A.toUpperCase(), B, NEVER].sort());
    assert.deepEqual(summaries[A.toUpperCase()], {
      lastStatus: MonitorStatus.DOWN, lastPing: null, uptime24h: (2 + 0.5) / 4, lastErrorMsg: "502 Bad Gateway",
      lastCheckedAt: new Date(NOW - HOUR), certExpiry: 10, certExpiryAt: null, domainExpiry: 99, edgeProtection: "Cloudflare", isLocalNetworkDown: false,
    });
    assert.equal(summaries[B].uptime24h, 1);
    assert.equal(summaries[B].lastStatus, MonitorStatus.UP);
    assert.equal(summaries[B].lastErrorMsg, null);
    assert.deepEqual(summaries[NEVER], {
      lastStatus: MonitorStatus.PENDING, lastPing: null, uptime24h: null, lastErrorMsg: null, lastCheckedAt: null,
      certExpiry: null, certExpiryAt: null, domainExpiry: null, edgeProtection: null, isLocalNetworkDown: false,
    });
    assert.deepEqual(await repo.getSummaries([]), {});
  });
});

test("heartbeats: informe de disponibilidad igual al cálculo sobre los mismos beats, sin debug", async () => {
  await withRepo(async (repo) => {
    const from = new Date(NOW - 10 * HOUR);
    const to = new Date(NOW);
    const aBeats = [
      beat(A, NOW - 10 * HOUR, MonitorStatus.UP),
      beat(A, NOW - 8 * HOUR, MonitorStatus.DOWN),
      beat(A, NOW - 7 * HOUR, MonitorStatus.UP),
    ];
    for (const b of aBeats) await repo.save(b);
    await repo.save(beat(A, NOW - 6 * HOUR, MonitorStatus.DOWN, { debug: true }));
    await repo.save(beat(A, NOW, MonitorStatus.DOWN)); // fuera de [from, to)
    await repo.save(beat(B, NOW - 11 * HOUR, MonitorStatus.DOWN)); // antes de from

    const report = await repo.getAvailabilityReport([A, B, "basura"], from, to, 3600);
    assert.deepEqual(Object.keys(report).sort(), [A, B]);
    assert.deepEqual(report[A], computeAvailabilityStats(aBeats.map((b) => ({ timestamp: b.timestamp, status: b.status })), from, to, 3600));
    assert.deepEqual(report[B], computeAvailabilityStats([], from, to, 3600));
  });
});

test("heartbeats: borrar por monitor elimina sus beats y su serie", async () => {
  await withRepo(async (repo, db) => {
    await repo.save(beat(A, NOW, MonitorStatus.UP));
    await repo.save(beat(B, NOW, MonitorStatus.UP));
    await repo.deleteByMonitor(A);
    await repo.deleteByMonitor("basura");
    assert.deepEqual(await repo.findSince(A, null), []);
    assert.equal((await repo.findSince(B, null)).length, 1);
    assert.equal(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM series")!.n, 1);
    // Volver a guardar crea una serie nueva.
    await repo.save(beat(A, NOW, MonitorStatus.UP));
    assert.equal((await repo.findSince(A, null)).length, 1);
  });
});
