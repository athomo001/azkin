// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { SetMonitorDebugUseCase } from "./set-monitor-debug.usecase";
import { ExpireDebugModesUseCase } from "./expire-debug-modes.usecase";
import { CheckNowUseCase } from "./check-now.usecase";
import { IMonitorRepository, UpdateMonitorData } from "../../ports/repositories/monitor-repository";
import { IMonitorDebugTraceRepository } from "../../ports/repositories/monitor-debug-trace-repository";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { IScheduler } from "../../ports/services/scheduler";
import { ICheckerRegistry } from "../../ports/services/check-strategy";
import { IMonitoringEngineConfigResolver } from "../../ports/services/monitoring-engine-config-resolver";
import { IMonitor } from "../../../domain/entities/monitor";
import { IMonitorDebugTrace } from "../../../domain/entities/monitor-debug-trace";

function makeMonitor(overrides: Partial<IMonitor> = {}): IMonitor {
  return {
    id: "m1",
    userId: "admin-1",
    name: "ILO ThinkSystem",
    type: "http",
    target: "https://172.16.171.40/",
    interval: 60,
    retries: 0,
    retryInterval: 60,
    group: "Casinos",
    tags: [],
    isActive: true,
    notificationIds: ["n1"],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function setup(initial: IMonitor[]) {
  const store = new Map(initial.map((m) => [m.id, { ...m }]));
  const audit: { action: string; metadata?: Record<string, unknown> }[] = [];
  const rescheduled: string[] = [];
  let deletedTraces = 0;
  const monitors = {
    findAll: async () => [...store.values()],
    findById: async (id: string) => store.get(id) ?? null,
    findInDebug: async () => [...store.values()].filter((m) => m.debugMode),
    update: async (id: string, data: UpdateMonitorData) => {
      const cur = store.get(id);
      if (!cur) return null;
      const next = { ...cur, ...data } as IMonitor;
      store.set(id, next);
      return next;
    },
  } as unknown as IMonitorRepository;
  const scheduler = { reschedule: (m: IMonitor) => rescheduled.push(m.id) } as unknown as IScheduler;
  const auditLog = {
    record: async (d: { action: string; metadata?: Record<string, unknown> }) => {
      audit.push(d);
      return { id: "a", createdAt: new Date(), ...d };
    },
  } as unknown as IAuditLogRepository;
  const saved: IMonitorDebugTrace[] = [];
  const traces = {
    save: async (t: IMonitorDebugTrace) => {
      saved.push(t);
    },
    deleteRange: async () => {
      deletedTraces = 7;
      return 7;
    },
  } as unknown as IMonitorDebugTraceRepository;
  return { store, audit, rescheduled, monitors, scheduler, auditLog, traces, saved, deleted: () => deletedTraces };
}

test("QA-036: activar debug fija el vencimiento (36 h por defecto), reprograma y audita MONITOR_DEBUG_ON", async () => {
  const env = setup([makeMonitor()]);
  const before = Date.now();
  const [m] = await new SetMonitorDebugUseCase(env.monitors, env.scheduler, env.auditLog, env.traces).execute({ actorId: "admin-1", monitorIds: ["m1"], enabled: true });
  assert.equal(m.debugMode, true);
  const until = new Date(m.debugUntil!).getTime();
  assert.ok(Math.abs(until - (before + 36 * 3600 * 1000)) < 5000);
  assert.deepEqual(env.rescheduled, ["m1"]);
  assert.equal(env.audit[0].action, "MONITOR_DEBUG_ON");
});

test("QA-036: 'unlimited' deja el debug sin vencimiento; desactivar con deleteTraces borra y audita", async () => {
  const env = setup([makeMonitor()]);
  const uc = new SetMonitorDebugUseCase(env.monitors, env.scheduler, env.auditLog, env.traces);
  const [on] = await uc.execute({ actorId: "a", monitorIds: ["m1"], enabled: true, duration: "unlimited" });
  assert.equal(on.debugUntil, null);
  const [off] = await uc.execute({ actorId: "a", monitorIds: ["m1"], enabled: false, deleteTraces: true });
  assert.equal(off.debugMode, false);
  assert.equal(env.deleted(), 7);
  assert.deepEqual(env.audit.map((a) => a.action), ["MONITOR_DEBUG_ON", "MONITOR_DEBUG_OFF", "MONITOR_DEBUG_TRACES_DELETED"]);
});

test("QA-036: la acción masiva por grupo activa debug en todos los monitores del grupo", async () => {
  const env = setup([makeMonitor({ id: "m1" }), makeMonitor({ id: "m2" }), makeMonitor({ id: "m3", group: "Otro" })]);
  const updated = await new SetMonitorDebugUseCase(env.monitors, env.scheduler, env.auditLog, env.traces).execute({ actorId: "a", group: "Casinos", enabled: true, duration: "1h" });
  assert.deepEqual(updated.map((m) => m.id).sort(), ["m1", "m2"]);
});

test("QA-036: el cron apaga solo los debug vencidos y deja MONITOR_DEBUG_EXPIRED", async () => {
  const env = setup([
    makeMonitor({ id: "vencido", debugMode: true, debugUntil: new Date(Date.now() - 60_000) }),
    makeMonitor({ id: "vigente", debugMode: true, debugUntil: new Date(Date.now() + 60_000) }),
    makeMonitor({ id: "sin-limite", debugMode: true, debugUntil: null }),
  ]);
  const expired = await new ExpireDebugModesUseCase(env.monitors, env.scheduler, env.auditLog).execute();
  assert.equal(expired, 1);
  assert.equal(env.store.get("vencido")!.debugMode, false);
  assert.equal(env.store.get("vigente")!.debugMode, true);
  assert.equal(env.store.get("sin-limite")!.debugMode, true);
  assert.deepEqual(env.audit.map((a) => a.action), ["MONITOR_DEBUG_EXPIRED"]);
});

test("QA-035: 'Probar ahora' devuelve la traza con errorCode y sugerencia, sin alertar; la guarda solo si el monitor está en debug", async () => {
  const registry: ICheckerRegistry = {
    resolve: () => ({ type: "http", check: async () => ({ ok: false, ping: null, msg: "self-signed certificate", detail: { systemCode: "DEPTH_ZERO_SELF_SIGNED_CERT" } }) }),
  };
  const config = { resolve: async () => ({ degradedLatencyMs: 5000, acceleratedIntervalSeconds: 15, flapThreshold: 4, flapWindowSeconds: 600 }) } as unknown as IMonitoringEngineConfigResolver;

  const normal = setup([makeMonitor()]);
  const out = await new CheckNowUseCase(normal.monitors, registry, config, normal.traces).execute("m1");
  assert.equal(out.trace.result.errorCode, "TLS_SELF_SIGNED");
  assert.match(out.hint ?? "", /Ignorar validación/);
  assert.equal(out.trace.alert.wouldNotify, false);
  assert.equal(normal.saved.length, 0);

  const inDebug = setup([makeMonitor({ debugMode: true, debugUntil: null })]);
  await new CheckNowUseCase(inDebug.monitors, registry, config, inDebug.traces).execute("m1");
  assert.equal(inDebug.saved.length, 1);
  assert.equal(inDebug.saved[0].trigger, "check-now");
});
