// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeTraces } from "./debug-analysis";
import { IMonitorDebugTrace } from "../../domain/entities/monitor-debug-trace";

function trace(i: number, status: string, errorCode: string | null, extra: Partial<IMonitorDebugTrace["result"]> = {}, connected?: number): IMonitorDebugTrace {
  return {
    monitorId: "m1",
    timestamp: new Date(Date.UTC(2026, 11, 1, 10, i)),
    trigger: "scheduled",
    durationMs: 10,
    context: {
      monitorName: "iLO",
      type: "http",
      target: "https://172.16.171.40/",
      interval: 60,
      retries: 0,
      retryInterval: 60,
      ignoreTls: false,
      sameHostAsAzkin: false,
      keyword: null,
      keywordMethod: null,
      retryAttempt: 0,
      reason: "normal",
      previousStatus: null,
    },
    result: {
      ok: status === "UP",
      ping: status === "UP" ? 100 + i : null,
      msg: errorCode ? "fallo" : "200 OK",
      errorCode,
      detail: connected === undefined ? null : { connectionsBefore: { connected } },
      ...extra,
    },
    network: { checked: false, localNetworkDown: false },
    decision: { status, rule: "", nextDelaySeconds: 60 },
    alert: { wouldNotify: status === "DOWN", eventType: status === "DOWN" ? "DOWN" : null, channels: 1, suppressedBy: "modo debug" },
  };
}

test("El análisis agrupa errores, cuenta transiciones y detecta saturación por cortes de conexión", async () => {
  const traces = [
    trace(0, "UP", null),
    trace(1, "DOWN", "CONN_RESET", {}, 3),
    trace(2, "UP", null),
    trace(3, "DOWN", "CONN_RESET", {}, 4),
    trace(4, "DOWN", "TIMEOUT", {}, 5),
    trace(5, "UP", null),
  ];
  const s = await analyzeTraces(traces, { type: "http", retries: 0, interval: 60, retryInterval: 60, ignoreTls: false });

  assert.equal(s.total, 6);
  assert.equal(s.failures, 3);
  assert.equal(s.transitions, 4);
  assert.equal(s.topError, "CONN_RESET");
  assert.equal(s.errors[0].count, 2);
  assert.equal(s.wouldHaveNotified, 3);
  assert.ok(s.insights.some((i) => i.includes("saturación")), "debe sugerir saturación del equipo");
  assert.deepEqual(s.recommendations.map((r) => r.key).sort(), ["interval", "retries"]);
  assert.equal(s.latency.p50, 102);
});

test("Con certificado autofirmado recomienda activar Ignorar TLS", async () => {
  const s = await analyzeTraces([trace(0, "DOWN", "TLS_SELF_SIGNED"), trace(1, "DOWN", "TLS_SELF_SIGNED")], { type: "http", ignoreTls: false, retries: 2, interval: 120 });
  assert.deepEqual(s.recommendations.map((r) => r.key), ["ignoreTls"]);
  assert.deepEqual(s.recommendations[0].patch, { ignoreTls: true });
});

test("Sin trazas el análisis lo explica en vez de fallar", async () => {
  const s = await analyzeTraces([]);
  assert.equal(s.total, 0);
  assert.match(s.insights[0], /Todavía no hay trazas/);
});

test("Si ningún chequeo conectó, lo atribuye a la red y no recomienda reintentos ni intervalo", async () => {
  const proxmox = (i: number) => {
    const t = trace(i, "DOWN", "TIMEOUT", { msg: "Connect Timeout Error (attempted address: 172.16.171.20:8006, timeout: 10000ms)" });
    t.context = { ...t.context, target: "https://172.16.171.20:8006", ignoreTls: true };
    return t;
  };
  const s = await analyzeTraces([0, 1, 2, 3, 4].map(proxmox), { type: "http", retries: 0, interval: 60, retryInterval: 60, ignoreTls: true });

  const insight = s.insights.find((i) => i.includes("Ningún chequeo logró conectar"));
  assert.ok(insight, "debe explicar que nunca conectó");
  assert.match(insight, /172\.16\.171\.20:8006/);
  assert.match(insight, /antes del handshake TLS/);
  assert.ok(!s.insights.some((i) => i.includes("probable saturación")), "no es saturación");
  assert.deepEqual(s.recommendations, []);
});

test("Con algún chequeo correcto, los timeouts se siguen tratando como intermitencia", async () => {
  const s = await analyzeTraces(
    [trace(0, "UP", null), trace(1, "DOWN", "TIMEOUT"), trace(2, "DOWN", "TIMEOUT"), trace(3, "DOWN", "TIMEOUT")],
    { type: "http", retries: 0, interval: 60, retryInterval: 60 },
  );
  assert.ok(!s.insights.some((i) => i.includes("Ningún chequeo logró conectar")));
  assert.ok(s.recommendations.some((r) => r.key === "retries"));
});
