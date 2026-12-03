// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyCheckError } from "./check-error-code";

test("QA-035: classifyCheckError reconoce los fallos típicos por código de sistema o mensaje", () => {
  const cases: [Parameters<typeof classifyCheckError>[0], string][] = [
    [{ msg: "getaddrinfo ENOTFOUND host.test" }, "DNS"],
    [{ msg: "fetch failed", systemCode: "ECONNREFUSED" }, "CONN_REFUSED"],
    [{ msg: "other side closed" }, "CONN_RESET"],
    [{ msg: "socket hang up" }, "CONN_RESET"],
    [{ msg: "timeout" }, "TIMEOUT"],
    [{ msg: "Connection timeout", systemCode: "ETIMEDOUT" }, "TIMEOUT"],
    [{ msg: "self-signed certificate" }, "TLS_SELF_SIGNED"],
    [{ msg: "x", systemCode: "CERT_HAS_EXPIRED" }, "TLS_EXPIRED"],
    [{ msg: "503 Service Unavailable" }, "HTTP_5XX"],
    [{ msg: "404 Not Found" }, "HTTP_4XX"],
    [{ msg: "Cloudflare: error de origen (522 )" }, "HTTP_5XX"],
    [{ msg: 'Keyword not found: "OK"' }, "KEYWORD"],
    [{ msg: "host unreachable" }, "HOST_UNREACHABLE"],
    [{ msg: "algo raro" }, "UNKNOWN"],
  ];
  for (const [input, expected] of cases) assert.equal(classifyCheckError(input), expected, JSON.stringify(input));
});
