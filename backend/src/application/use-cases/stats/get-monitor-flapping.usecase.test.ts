// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeFlapping } from "./get-monitor-flapping.usecase";
import { MonitorStatus } from "../../../domain/value-objects/monitor-status";
import { IHeartbeat } from "../../../domain/entities/heartbeat";

const beat = (status: MonitorStatus, errorCode: string | null = null): IHeartbeat => ({
  monitorId: "m1",
  timestamp: new Date(),
  status,
  ping: null,
  msg: null,
  errorCode,
});

test("QA-035: el resumen de flapping cuenta transiciones confirmadas, reintentos recuperados y el motivo más frecuente", () => {
  const s = summarizeFlapping(
    [
      beat(MonitorStatus.UP),
      beat(MonitorStatus.PENDING, "CONN_RESET"),
      beat(MonitorStatus.UP),
      beat(MonitorStatus.DOWN, "CONN_RESET"),
      beat(MonitorStatus.DOWN, "TIMEOUT"),
      beat(MonitorStatus.UP),
    ],
    24,
  );
  assert.equal(s.checks, 6);
  assert.equal(s.transitions, 2, "UP→DOWN→UP: el PENDING no es una transición confirmada");
  assert.equal(s.failures, 3);
  assert.equal(s.recoveredOnRetry, 1);
  assert.equal(s.topErrorCode, "CONN_RESET");
  assert.equal(s.topErrorCount, 2);
  assert.ok(s.topErrorHint);
});
