// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { MonitorVulnCleanup, SKIP_CVE_RESOLUTION_REASON, UpdateMonitorUseCase } from "./update-monitor.usecase";
import { IMonitorRepository } from "../../ports/repositories/monitor-repository";
import { IScheduler } from "../../ports/services/scheduler";
import { IAuditLogRepository, RecordAuditLogData } from "../../ports/repositories/audit-log-repository";
import { IMonitor } from "../../../domain/entities/monitor";
import { stub } from "../../../test-support/stub";

function makeMonitor(overrides: Partial<IMonitor> = {}): IMonitor {
  return {
    id: "m-1",
    userId: "admin-1",
    name: "SNMP switch",
    type: "snmp",
    target: "10.0.0.1",
    interval: 60,
    retries: 0,
    retryInterval: 60,
    group: null,
    tags: [],
    isActive: true,
    notificationIds: [],
    snmpCommunity: "old-community",
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

const scheduler: IScheduler = {
  start: async () => undefined,
  schedule: () => undefined,
  reschedule: () => undefined,
  unschedule: () => undefined,
  stopAll: () => undefined,
  receivePushHeartbeat: async () => undefined,
};

function makeAuditLogSpy(): { auditLog: IAuditLogRepository; calls: RecordAuditLogData[] } {
  const calls: RecordAuditLogData[] = [];
  const auditLog = stub<IAuditLogRepository>({
    record: async (data) => {
      calls.push(data);
      return { id: "log-1", targetIds: data.targetIds ?? [], metadata: data.metadata ?? {}, createdAt: new Date(), ...data } as never;
    },
    listRecent: async () => [],
    listAll: async () => [],
    deleteAll: async () => 0,
  });
  return { auditLog, calls };
}

test("UpdateMonitorUseCase enmascara snmpCommunity en el diff del audit log", async () => {
  const before = makeMonitor();
  const after = makeMonitor({ snmpCommunity: "new-community" });
  const monitors: IMonitorRepository = {
    findById: async () => before,
    update: async () => after,
  } as unknown as IMonitorRepository;
  const { auditLog, calls } = makeAuditLogSpy();

  const useCase = new UpdateMonitorUseCase(monitors, scheduler, auditLog);
  await useCase.execute("actor-1", "m-1", { snmpCommunity: "new-community" });

  assert.equal(calls.length, 1);
  const changes = calls[0].metadata?.changes as Record<string, { from: unknown; to: unknown }>;
  assert.ok(changes.snmpCommunity, "el campo debe seguir apareciendo en el diff");
  assert.notEqual(changes.snmpCommunity.from, "old-community");
  assert.notEqual(changes.snmpCommunity.to, "new-community");
  assert.ok(String(changes.snmpCommunity.to).includes("••••"));
});

test("UpdateMonitorUseCase no enmascara campos no sensibles en el diff", async () => {
  const before = makeMonitor();
  const after = makeMonitor({ name: "Nuevo nombre" });
  const monitors: IMonitorRepository = {
    findById: async () => before,
    update: async () => after,
  } as unknown as IMonitorRepository;
  const { auditLog, calls } = makeAuditLogSpy();

  const useCase = new UpdateMonitorUseCase(monitors, scheduler, auditLog);
  await useCase.execute("actor-1", "m-1", { name: "Nuevo nombre" });

  const changes = calls[0].metadata?.changes as Record<string, { from: unknown; to: unknown }>;
  assert.equal(changes.name.from, "SNMP switch");
  assert.equal(changes.name.to, "Nuevo nombre");
});

test("UpdateMonitorUseCase reprograma el monitor al reactivarlo", async () => {
  const before = makeMonitor({ isActive: false });
  const after = makeMonitor({ isActive: true });
  let scheduleCalls = 0;
  let triggerCheckCalls = 0;
  const schedulerSpy: IScheduler = {
    ...scheduler,
    schedule: () => {
      scheduleCalls += 1;
    },
    triggerCheck: async () => {
      triggerCheckCalls += 1;
    },
    unschedule: () => {
      throw new Error("no debería desagendar al reactivar");
    },
  };

  const monitors: IMonitorRepository = {
    findById: async () => before,
    update: async () => after,
  } as unknown as IMonitorRepository;
  const { auditLog } = makeAuditLogSpy();

  const useCase = new UpdateMonitorUseCase(monitors, schedulerSpy, auditLog);
  await useCase.execute("actor-1", "m-1", { isActive: true });

  assert.equal(scheduleCalls, 1, "al reactivar debe volver a agendarse");
  assert.equal(triggerCheckCalls, 1, "al reactivar debe disparar un beat inmediato");
});

test("UpdateMonitorUseCase limpia fingerprint y resuelve hallazgos al activar skipCveAnalysis", async () => {
  const before = makeMonitor({ skipCveAnalysis: false });
  const after = makeMonitor({ skipCveAnalysis: true });
  const deletedFingerprints: string[] = [];
  const resolvedMonitors: { id: string; reason: string }[] = [];
  const cleanup: MonitorVulnCleanup = {
    deleteFingerprint: async (monitorId) => {
      deletedFingerprints.push(monitorId);
    },
    resolveByMonitor: async (monitorId, reason) => {
      resolvedMonitors.push({ id: monitorId, reason });
      return 2;
    },
    resetCveChecks: async () => 0,
  };
  const monitors: IMonitorRepository = {
    findById: async () => before,
    update: async () => after,
  } as unknown as IMonitorRepository;
  const { auditLog } = makeAuditLogSpy();

  const useCase = new UpdateMonitorUseCase(monitors, scheduler, auditLog, cleanup);
  await useCase.execute("actor-1", "m-1", { skipCveAnalysis: true });

  assert.deepEqual(deletedFingerprints, ["m-1"]);
  assert.deepEqual(resolvedMonitors, [{ id: "m-1", reason: SKIP_CVE_RESOLUTION_REASON }]);
});

test("UpdateMonitorUseCase al desactivar skipCveAnalysis repite la carga inicial de sus componentes", async () => {
  const before = makeMonitor({ skipCveAnalysis: true });
  const after = makeMonitor({ skipCveAnalysis: false });
  const calls: string[] = [];
  const cleanup: MonitorVulnCleanup = {
    deleteFingerprint: async () => {
      calls.push("deleteFingerprint");
    },
    resolveByMonitor: async () => {
      calls.push("resolveByMonitor");
      return 0;
    },
    resetCveChecks: async (monitorId) => {
      calls.push(`resetCveChecks:${monitorId}`);
      return 3;
    },
  };
  const monitors: IMonitorRepository = {
    findById: async () => before,
    update: async () => after,
  } as unknown as IMonitorRepository;
  const { auditLog } = makeAuditLogSpy();

  await new UpdateMonitorUseCase(monitors, scheduler, auditLog, cleanup).execute("actor-1", "m-1", { skipCveAnalysis: false });
  assert.deepEqual(calls, ["resetCveChecks:m-1"]);

  // Sin cambio del flag no toca nada.
  calls.length = 0;
  const same: IMonitorRepository = { findById: async () => after, update: async () => after } as unknown as IMonitorRepository;
  await new UpdateMonitorUseCase(same, scheduler, auditLog, cleanup).execute("actor-1", "m-1", { name: "x" });
  assert.deepEqual(calls, []);
});
