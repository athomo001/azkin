// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { RawDebugLogger } from "./raw-debug-log";

test("RawDebugLogger enmascara cabeceras sensibles y acota cantidad y longitud de líneas", () => {
  const log = new RawDebugLogger();
  log.logHeaders(">", { Authorization: "Bearer secret-123", "X-Trace": "ok" });
  log.log("x".repeat(2000));

  for (let i = 0; i < 300; i++) {
    log.log(`linea-${i}`);
  }

  const lines = log.entries();
  assert.ok(lines.some((l) => l.includes("> Authorization:") && !l.includes("secret-123")));
  assert.ok(lines.some((l) => l.includes("> X-Trace: ok")));
  assert.ok(lines[2].length < 1100);
  assert.ok(lines[lines.length - 1].includes("recortado"));
});
