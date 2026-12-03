// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { FederationFetchClient } from "./federation-fetch-client";
import { ResponseTooLargeError, readBodySnippet, readJsonLimited } from "./bounded-body";
import { ValidationError } from "../../domain/errors/domain-error";

const peer = { remoteUrl: "https://par.example", secret: "s" };

function clientReturning(body: ConstructorParameters<typeof Response>[0], init: ResponseInit = {}) {
  const calls: RequestInit[] = [];
  const client = new FederationFetchClient(async (_url, requestInit) => {
    calls.push(requestInit ?? {});
    return new Response(body, init);
  });
  return { client, calls };
}

/** Stream que emite `chunks` trozos de 64 KB sin terminar de golpe; cuenta cuántos se leyeron. */
function endlessStream(chunks: number) {
  let emitted = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (emitted >= chunks) return controller.close();
      emitted++;
      controller.enqueue(new Uint8Array(64 * 1024).fill(0x61));
    },
  });
  return { stream, emitted: () => emitted };
}

test("readBodySnippet deja de leer al llegar al tope", async () => {
  const { stream, emitted } = endlessStream(1000);
  const result = await readBodySnippet({ body: stream }, 100 * 1024);
  assert.equal(result.truncated, true);
  assert.equal(result.bytes, 100 * 1024);
  assert.ok(emitted() < 10, `leyó ${emitted()} trozos`);
});

test("readJsonLimited rechaza un body que pasa el tope", async () => {
  const { stream } = endlessStream(100);
  await assert.rejects(readJsonLimited({ body: stream }, 1024), ResponseTooLargeError);
  assert.deepEqual(await readJsonLimited(new Response('{"a":1}'), 1024), { a: 1 });
});

test("todas las llamadas a un par llevan timeout y no siguen redirecciones", async () => {
  const { client, calls } = clientReturning("[]", { headers: { "content-type": "application/json" } });
  await client.listRemoteMonitors(peer);
  await client.syncHeartbeats(peer, "m1", null);
  await client.notifyRevocation(peer);
  for (const init of calls) {
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(init.redirect, "error");
  }
});

test("un par que devuelve datos con forma inesperada se rechaza", async () => {
  const { client } = clientReturning(JSON.stringify([{ timestamp: "ayer", status: "UP", ping: 1 }]));
  await assert.rejects(client.syncHeartbeats(peer, "m1", null), ValidationError);
});

test("un par que devuelve un body gigante se corta sin cargarlo entero", async () => {
  const { stream, emitted } = endlessStream(10_000);
  const { client } = clientReturning(stream);
  await assert.rejects(client.listRemoteMonitors(peer), ValidationError);
  assert.ok(emitted() < 100, `leyó ${emitted()} trozos de 64 KB`);
});

test("latidos válidos de un par se devuelven tal cual", async () => {
  const beats = [{ timestamp: "2026-12-01T10:00:00.000Z", status: 1, ping: 12 }];
  const { client } = clientReturning(JSON.stringify(beats));
  assert.deepEqual(await client.syncHeartbeats(peer, "m1", null), beats);
});
