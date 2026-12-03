// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { CheckerRegistry } from "./registry";
import { CheckOptions, CheckResult, ICheckStrategy } from "../../application/ports/services/check-strategy";
import { IMonitor } from "../../domain/entities/monitor";

test("El registro pasa las opciones al checker (sin ellas el modo debug no guarda el detalle)", async () => {
  const received: (CheckOptions | undefined)[] = [];
  const strategy: ICheckStrategy = {
    type: "http",
    check: async (_monitor: IMonitor, options?: CheckOptions): Promise<CheckResult> => {
      received.push(options);
      return { ok: true, ping: 1, msg: "200 OK" };
    },
  };
  const registry = new CheckerRegistry([strategy], (fn) => fn());
  const monitor = { id: "m1", type: "http" } as IMonitor;

  await registry.resolve("http").check(monitor, { debug: true });
  await registry.resolve("http").check(monitor);

  assert.deepEqual(received, [{ debug: true }, undefined]);
});
