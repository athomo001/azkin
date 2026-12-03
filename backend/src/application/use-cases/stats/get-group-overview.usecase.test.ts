// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { GetGroupOverviewUseCase } from "./get-group-overview.usecase";
import { IMonitorRepository } from "../../ports/repositories/monitor-repository";
import { HeartbeatSummary, IHeartbeatRepository } from "../../ports/repositories/heartbeat-repository";
import { IMonitor } from "../../../domain/entities/monitor";
import { MonitorStatus } from "../../../domain/value-objects/monitor-status";
import { stub } from "../../../test-support/stub";

function makeMonitor(id: string, overrides: Partial<IMonitor> = {}): IMonitor {
  return {
    id,
    userId: "admin-1",
    name: `Monitor ${id}`,
    type: "http",
    target: `https://${id}.test`,
    interval: 60,
    retries: 0,
    retryInterval: 60,
    group: "CDC",
    tags: [],
    isActive: true,
    notificationIds: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

test("QA-036: GetGroupOverviewUseCase excluye monitores en modo debug del estado y latencia consolidada del grupo", async () => {
  const mUp = makeMonitor("m1");
  const mDebugDown = makeMonitor("m2", { debugMode: true, debugUntil: new Date(Date.now() + 60_000) });

  const monitorsRepo = stub<IMonitorRepository>({
    create: async () => mUp,
    findAll: async () => [mUp, mDebugDown],
    findById: async () => null,
    update: async () => null,
    delete: async () => true,
    deleteMany: async () => 0,
    findAllActive: async () => [mUp, mDebugDown],
    distinctTags: async () => [],
  });

  const summaries: Record<string, HeartbeatSummary> = {
    m1: {
      lastStatus: MonitorStatus.UP,
      lastPing: 40,
      uptime24h: 1,
      lastErrorMsg: null,
      lastCheckedAt: new Date(),
      isLocalNetworkDown: false,
    },
    m2: {
      lastStatus: MonitorStatus.DOWN,
      lastPing: 900,
      uptime24h: 0.5,
      lastErrorMsg: "Timeout",
      lastCheckedAt: new Date(),
      isLocalNetworkDown: false,
    },
  };

  const heartbeats = stub<IHeartbeatRepository>({
    save: async () => undefined,
    findLast24h: async () => [],
    findHistory: async () => [],
    deleteByMonitor: async () => undefined,
    getSummaries: async () => summaries,
    findLastEventsForMonitors: async () => [],
  });

  const useCase = new GetGroupOverviewUseCase(monitorsRepo, heartbeats);
  const overview = await useCase.execute("admin-1", "admin", "admin-1", [], "CDC");

  assert.equal(overview.overallStatus, MonitorStatus.UP);
  assert.equal(overview.avgPing, 40);
  assert.equal(overview.monitors.length, 2);
});
