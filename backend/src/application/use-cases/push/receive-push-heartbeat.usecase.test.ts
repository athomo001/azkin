// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { ReceivePushHeartbeatUseCase, PUSH_MSG_MAX_LENGTH } from "./receive-push-heartbeat.usecase";
import { IMonitorRepository } from "../../ports/repositories/monitor-repository";
import { IScheduler } from "../../ports/services/scheduler";
import { IMonitor } from "../../../domain/entities/monitor";
import { NotFoundError, ValidationError } from "../../../domain/errors/domain-error";

function makeMonitor(overrides: Partial<IMonitor> = {}): IMonitor {
  return {
    id: "m-push",
    userId: "admin-1",
    name: "Backup nocturno",
    type: "push",
    target: "",
    interval: 3600,
    retries: 0,
    retryInterval: 60,
    group: null,
    tags: [],
    isActive: true,
    notificationIds: [],
    pushToken: "token-1",
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function setup(monitor: IMonitor | null) {
  const calls: unknown[][] = [];
  const monitors = {
    findByPushToken: async (token: string) => (monitor && monitor.pushToken === token ? monitor : null),
  } as unknown as IMonitorRepository;
  const scheduler = {
    receivePushHeartbeat: async (...args: unknown[]) => {
      calls.push(args);
    },
  } as unknown as IScheduler;
  return { useCase: new ReceivePushHeartbeatUseCase(monitors, scheduler), calls };
}

test("QA-020: un push válido llega al scheduler con status/ping/msg normalizados", async () => {
  const { useCase, calls } = setup(makeMonitor());
  await useCase.execute({ pushToken: "token-1", status: "DOWN", ping: "12.6", msg: "  falló el backup  " });
  assert.deepEqual(calls, [["m-push", "down", 13, "falló el backup"]]);
});

test("QA-020: sin parámetros el push se registra como UP", async () => {
  const { useCase, calls } = setup(makeMonitor());
  await useCase.execute({ pushToken: "token-1" });
  assert.deepEqual(calls, [["m-push", "up", undefined, undefined]]);
});

test("QA-020: token desconocido o monitor pausado responden 404 sin tocar el scheduler", async () => {
  const unknown = setup(makeMonitor());
  await assert.rejects(() => unknown.useCase.execute({ pushToken: "otro" }), NotFoundError);
  const paused = setup(makeMonitor({ isActive: false }));
  await assert.rejects(() => paused.useCase.execute({ pushToken: "token-1" }), NotFoundError);
  assert.equal(unknown.calls.length + paused.calls.length, 0);
});

test("QA-020: status o ping inválidos se rechazan con 400", async () => {
  const { useCase } = setup(makeMonitor());
  await assert.rejects(() => useCase.execute({ pushToken: "token-1", status: "maybe" }), ValidationError);
  await assert.rejects(() => useCase.execute({ pushToken: "token-1", ping: "-5" }), ValidationError);
  await assert.rejects(() => useCase.execute({ pushToken: "token-1", ping: "abc" }), ValidationError);
});

test("QA-020: el mensaje se recorta al tope permitido", async () => {
  const { useCase, calls } = setup(makeMonitor());
  await useCase.execute({ pushToken: "token-1", msg: "x".repeat(PUSH_MSG_MAX_LENGTH + 100) });
  assert.equal((calls[0][3] as string).length, PUSH_MSG_MAX_LENGTH);
});
