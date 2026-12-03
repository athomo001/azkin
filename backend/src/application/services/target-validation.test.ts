// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { isHostOrIp } from "./target-validation";

test("QA-029: isHostOrIp acepta IPs y hostnames válidos", () => {
  for (const v of ["8.8.8.8", "192.168.1.50", "::1", "fe80::1", "[2001:db8::1]", "www.google.com", "srv-01.lan", "localhost", "example.com."]) {
    assert.equal(isHostOrIp(v), true, v);
  }
});

test("QA-029: isHostOrIp rechaza opciones de comando, URLs y valores mal formados", () => {
  for (const v of ["-f", "-c 1000 8.8.8.8", "http://host", "host name", "a..b", "-host.com", "host-.com", "", "host;rm"]) {
    assert.equal(isHostOrIp(v), false, v);
  }
});
