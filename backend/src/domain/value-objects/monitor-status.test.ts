// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { MonitorStatus, toEventStatusLabel } from "./monitor-status";

test("QA-037: un reintento (PENDING) tiene su propia etiqueta y no se muestra como DOWN", () => {
  assert.equal(toEventStatusLabel(MonitorStatus.PENDING), "PENDING");
  assert.equal(toEventStatusLabel(MonitorStatus.DOWN), "DOWN");
  assert.equal(toEventStatusLabel(MonitorStatus.UP), "UP");
  assert.equal(toEventStatusLabel(MonitorStatus.MAINTENANCE), "MAINTENANCE");
  assert.equal(toEventStatusLabel(MonitorStatus.DEGRADED), "DEGRADED");
});
