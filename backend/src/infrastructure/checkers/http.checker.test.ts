// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "http";
import { MockAgent, setGlobalDispatcher, getGlobalDispatcher } from "undici";
import { discardResponseBody, extractFetchErrorMessage, HttpChecker } from "./http.checker";
import { IMonitor } from "../../domain/entities/monitor";

function makeMonitor(overrides: Partial<IMonitor> = {}): IMonitor {
  return {
    id: "m1",
    userId: "admin-1",
    name: "Monitor de prueba",
    type: "http",
    // http:// (no https://) a propósito: evita que `HttpChecker.check()` dispare la consulta real
    // de expiración de certificado SSL (`getSslExpiryDays`, vía `tls.connect` directo, fuera del
    // dispatcher mockeado de undici) que requeriría egress de red/DNS real en el entorno de test.
    target: "http://example.test/",
    interval: 60,
    retries: 0,
    retryInterval: 20,
    group: null,
    tags: [],
    isActive: true,
    notificationIds: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

/** Intercepta `undiciFetch` (dispatcher global) devolviendo una respuesta fija con los headers
 * indicados — evita depender de red real para probar la clasificación de códigos de borde de
 * Cloudflare/Vercel en `HttpChecker.check()`. */
async function withMockedResponse<T>(
  status: number,
  headers: Record<string, string>,
  run: () => Promise<T>,
): Promise<T> {
  const originalDispatcher = getGlobalDispatcher();
  const agent = new MockAgent();
  agent.disableNetConnect();
  setGlobalDispatcher(agent);
  agent
    .get("http://example.test")
    .intercept({ path: "/", method: "GET" })
    .reply(status, "", { headers });
  try {
    return await run();
  } finally {
    setGlobalDispatcher(originalDispatcher);
    await agent.close();
  }
}

test("extractFetchErrorMessage prefiere el mensaje de la causa real (undici envuelve en 'fetch failed')", () => {
  const cause = new Error("self-signed certificate");
  const err = new TypeError("fetch failed", { cause });
  assert.equal(extractFetchErrorMessage(err), "self-signed certificate");
});

test("extractFetchErrorMessage usa el mensaje del error si no hay causa", () => {
  const err = new Error("ENOTFOUND");
  assert.equal(extractFetchErrorMessage(err), "ENOTFOUND");
});

test("extractFetchErrorMessage tiene un fallback para valores que no son Error", () => {
  assert.equal(extractFetchErrorMessage("algo raro"), "request failed");
  assert.equal(extractFetchErrorMessage(undefined), "request failed");
});

test("Cloudflare 429 (rate limit del WAF) se reporta como UP, no como caída", async () => {
  const checker = new HttpChecker(undefined, getGlobalDispatcher);
  const result = await withMockedResponse(429, { "cf-ray": "abc123" }, () =>
    checker.check(makeMonitor()),
  );
  assert.equal(result.ok, true);
  assert.match(result.msg ?? "", /CF WAF - 429/);
});

test("Cloudflare 403 (bloqueo del WAF) sigue reportándose como UP", async () => {
  const checker = new HttpChecker(undefined, getGlobalDispatcher);
  const result = await withMockedResponse(403, { server: "cloudflare" }, () =>
    checker.check(makeMonitor()),
  );
  assert.equal(result.ok, true);
  assert.match(result.msg ?? "", /CF WAF - 403/);
});

test("Cloudflare 522 (origen inalcanzable) se reporta como caída real, no se fuerza a UP", async () => {
  const checker = new HttpChecker(undefined, getGlobalDispatcher);
  const result = await withMockedResponse(522, { "cf-ray": "abc123" }, () =>
    checker.check(makeMonitor()),
  );
  assert.equal(result.ok, false, "522 indica un problema real entre Cloudflare y el origen");
  assert.match(result.msg ?? "", /error de origen/);
});

test("Vercel 429 (rate limit del edge) se reporta como UP, no como caída", async () => {
  const checker = new HttpChecker(undefined, getGlobalDispatcher);
  const result = await withMockedResponse(429, { "x-vercel-id": "cdg1::abcde-123" }, () =>
    checker.check(makeMonitor()),
  );
  assert.equal(result.ok, true);
  assert.match(result.msg ?? "", /Vercel Edge - 429/);
});

test("Akamai 403 (challenge WAF / Bot Manager) se reporta como UP, no como caída", async () => {
  const checker = new HttpChecker(undefined, getGlobalDispatcher);
  const result = await withMockedResponse(
    403,
    { server: "AkamaiGHost", "x-akamai-transformed": "9 1234 0 pmb=mRUM,1" },
    () => checker.check(makeMonitor()),
  );
  assert.equal(result.ok, true);
  assert.equal(result.edgeProtection, "Akamai");
  assert.match(result.msg ?? "", /Akamai WAF - 403/);
});

test("Akamai 502 sí se reporta como DOWN", async () => {
  const checker = new HttpChecker(undefined, getGlobalDispatcher);
  const result = await withMockedResponse(502, { server: "AkamaiGHost" }, () =>
    checker.check(makeMonitor()),
  );
  assert.equal(result.ok, false);
  assert.equal(result.edgeProtection, "Akamai");
});

test("un 500 sin headers de Cloudflare/Vercel se reporta como caída normal", async () => {
  const checker = new HttpChecker(undefined, getGlobalDispatcher);
  const result = await withMockedResponse(500, {}, () => checker.check(makeMonitor()));
  assert.equal(result.ok, false);
});

test("DiscardResponseBody cancela el body para liberar la conexion", async () => {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      controller.enqueue(new TextEncoder().encode("<html>login</html>"));
    },
    cancel() {
      cancelled = true;
    },
  });
  await discardResponseBody({ body });
  assert.equal(cancelled, true);
});

test("DiscardResponseBody tolera body nulo o ya cerrado", async () => {
  await discardResponseBody({ body: null });
  const body = new ReadableStream<Uint8Array>({ start: (c) => c.close() });
  await body.getReader().read();
  await discardResponseBody({ body });
});

test("Un 200 sin keyword sigue siendo UP tras liberar el body", async () => {
  const result = await withMockedResponse(200, {}, () => new HttpChecker(undefined, getGlobalDispatcher).check(makeMonitor()));
  assert.equal(result.ok, true);
  assert.equal(result.msg, "200 OK");
});

test("HttpChecker en modo debug registra TCP, redirecciones, headers en bruto y enmascara secretos", async () => {
  const server = http.createServer((req, res) => {
    if (req.url === "/start") {
      res.writeHead(302, { Location: "/final", "X-Debug-Hop": "hop1" });
      res.end();
      return;
    }
    res.writeHead(200, { "Content-Type": "text/html", "Set-Cookie": "sid=super-secret-cookie" });
    res.end("<html><body>OK_PANEL</body></html>");
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const addr = server.address() as { port: number };
    const result = await new HttpChecker(undefined, getGlobalDispatcher).check(
      makeMonitor({
        target: `http://127.0.0.1:${addr.port}/start`,
        headers: { Authorization: "Bearer token-super-secreto", "X-Custom": "visible" },
        keyword: "OK_PANEL",
      }),
      { debug: true },
    );

    assert.equal(result.ok, true);
    const rawLog = (result.detail?.rawLog ?? []) as string[];
    const joined = rawLog.join("\n");

    assert.match(joined, /\* Inicio HTTP\(S\):/);
    assert.match(joined, /\* Socket TCP conectado:/);
    assert.match(joined, /> GET \/start HTTP\/1\.1/);
    assert.match(joined, /\* Redirección #1 \(302\)/);
    assert.match(joined, /> GET \/final HTTP\/1\.1/);
    assert.match(joined, /< HTTP\/1\.1 200 OK/);
    assert.match(joined, /Keyword "OK_PANEL".*ENCONTRADA/);
    assert.ok(!joined.includes("token-super-secreto"), "No debe filtrar Authorization en rawLog");
    assert.ok(!joined.includes("super-secret-cookie"), "No debe filtrar Set-Cookie en rawLog");
    assert.equal((result.detail?.redirects as unknown[])?.length, 1);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("Un monitor contra la metadata de la nube falla sin salir a la red", async () => {
  const result = await new HttpChecker().check(makeMonitor({ target: "http://169.254.169.254/latest/meta-data/" }));
  assert.equal(result.ok, false);
  assert.match(result.msg ?? "", /destino bloqueado/);
});

test("Con keyword el body se lee con tope; lo que viene después no se carga", async () => {
  const filler = Buffer.alloc(1024 * 1024, 0x61);
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.write("INICIO_OK");
    let sent = 0;
    const pump = () => {
      // 64 MB en total: si el checker leyera todo, el test tardaría y gastaría esa memoria.
      while (sent < 64 && res.write(filler)) sent++;
      if (sent < 64) res.once("drain", () => { sent++; pump(); });
      else res.end("FIN_OK");
    };
    pump();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const port = (server.address() as { port: number }).port;
    const checker = new HttpChecker(undefined, getGlobalDispatcher);
    const found = await checker.check(makeMonitor({ target: `http://127.0.0.1:${port}/`, keyword: "INICIO_OK" }));
    assert.equal(found.ok, true);
    const beyondCap = await checker.check(makeMonitor({ target: `http://127.0.0.1:${port}/`, keyword: "FIN_OK" }));
    assert.equal(beyondCap.ok, false);
    assert.match(beyondCap.msg ?? "", /Keyword not found/);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
