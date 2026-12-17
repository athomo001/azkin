// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { detectEdgeProvider } from "./edge-provider-detector";

test("detectEdgeProvider reconoce Cloudflare normal y Cloudflare WAF bloqueado", () => {
  assert.equal(detectEdgeProvider({ status: 200, headers: { server: "cloudflare", "cf-ray": "abc-GRU" } }), "Cloudflare");
  assert.equal(
    detectEdgeProvider({ status: 403, headers: { server: "cloudflare", "cf-mitigated": "challenge", "cf-ray": "abc-GRU" } }),
    "Cloudflare (WAF)",
  );
});

test("detectEdgeProvider reconoce Akamai, CloudFront, Imperva, Sucuri, AppTrana y DigitalOcean", () => {
  assert.equal(detectEdgeProvider({ status: 200, headers: { "x-akamai-transformed": "9 - 0 pmb=mTOE,1" } }), "Akamai");
  assert.equal(detectEdgeProvider({ status: 200, headers: { "x-amz-cf-id": "xyz123==" } }), "Amazon CloudFront");
  assert.equal(
    detectEdgeProvider({ status: 200, headers: { "set-cookie": "incap_ses_123_456=abc; path=/" } }),
    "Imperva (Incapsula)",
  );
  assert.equal(detectEdgeProvider({ status: 200, headers: { "x-sucuri-id": "12345" } }), "Sucuri");
  assert.equal(detectEdgeProvider({ status: 200, headers: { server: "AppTrana" } }), "AppTrana WAAP");
  assert.equal(detectEdgeProvider({ status: 200, headers: { "x-do-app-origin": "app-1" } }), "DigitalOcean");
  assert.equal(detectEdgeProvider({ status: 200, headers: { "x-azure-ref": "0abc" } }), "Azure Front Door");
  assert.equal(detectEdgeProvider({ status: 200, headers: { "x-served-by": "cache-scl1022-SCL" } }), "Fastly");
  assert.equal(detectEdgeProvider({ status: 200, headers: { "x-vercel-id": "gru1::abc" } }), "Vercel");
});

test("detectEdgeProvider devuelve null cuando responde un servidor directo sin proxy", () => {
  assert.equal(detectEdgeProvider({ status: 200, headers: { server: "nginx/1.24.0" } }), null);
});
