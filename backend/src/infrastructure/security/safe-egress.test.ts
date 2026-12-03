// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import dgram from "dgram";
import http from "http";
import { AddressInfo } from "net";
import { PERMISSIVE_EGRESS_POLICY } from "../../application/services/egress-policy";
import { checkTcpReachability } from "../../application/services/check-tcp-reachability";
import {
  EgressBlockedError,
  assertAddressAllowed,
  assertHostAllowed,
  assertLiteralAllowed,
  configureEgressPolicy,
  safeFetch,
  safeLookup,
  safeUdpLookup,
} from "./safe-egress";

const BLOCK_LOOPBACK = { ...PERMISSIVE_EGRESS_POLICY, blockLoopback: true };

afterEach(() => configureEgressPolicy(PERMISSIVE_EGRESS_POLICY));

async function withServer(
  handler: http.RequestListener,
  run: (port: number) => Promise<void>,
): Promise<void> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await run((server.address() as AddressInfo).port);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test("safeFetch llega al destino cuando la política lo permite", async () => {
  await withServer((_req, res) => res.end("ok"), async (port) => {
    const res = await safeFetch(`http://127.0.0.1:${port}/`);
    assert.equal(await res.text(), "ok");
  });
});

test("safeFetch rechaza una IP literal bloqueada y por hostname resuelto", async () => {
  configureEgressPolicy(BLOCK_LOOPBACK);
  await withServer((_req, res) => res.end("ok"), async (port) => {
    for (const url of [`http://127.0.0.1:${port}/`, `http://localhost:${port}/`]) {
      await assert.rejects(safeFetch(url), (err: Error & { cause?: { code?: string } }) => {
        assert.equal(err.cause?.code, "EGRESS_BLOCKED", url);
        return true;
      });
    }
  });
});

test("una redirección hacia un destino bloqueado se corta en el salto", async () => {
  await withServer(
    (req, res) => {
      if (req.url === "/redir") {
        res.writeHead(302, { location: "http://169.254.169.254/latest/meta-data/" });
        res.end();
        return;
      }
      res.end("ok");
    },
    async (port) => {
      await assert.rejects(safeFetch(`http://127.0.0.1:${port}/redir`), (err: Error & { cause?: { code?: string } }) => {
        assert.equal(err.cause?.code, "EGRESS_BLOCKED");
        return true;
      });
    },
  );
});

test("checkTcpReachability con el guard bloquea literal y hostname", async () => {
  configureEgressPolicy(BLOCK_LOOPBACK);
  const guard = { assertLiteral: assertLiteralAllowed, lookup: safeLookup };
  await withServer((_req, res) => res.end(), async (port) => {
    const literal = await checkTcpReachability("127.0.0.1", port, 2000, guard);
    assert.equal(literal.reachable, false);
    assert.match(literal.error ?? "", /destino bloqueado/);
    const byName = await checkTcpReachability("localhost", port, 2000, guard);
    assert.equal(byName.reachable, false);
    assert.match(byName.error ?? "", /destino bloqueado/);
  });
});

test("safeUdpLookup bloquea un envío UDP hacia un hostname resuelto a una IP bloqueada", async () => {
  configureEgressPolicy(BLOCK_LOOPBACK);
  const socket = dgram.createSocket({ type: "udp4", lookup: safeUdpLookup });
  try {
    const error = await new Promise<Error | null>((resolve) => socket.send(Buffer.alloc(0), 9, "localhost", (err) => resolve(err)));
    assert.ok(error instanceof EgressBlockedError);
  } finally {
    socket.close();
  }
});

test("host.docker.internal queda exento del loopback/red interna, nunca de la metadata", () => {
  configureEgressPolicy({ ...BLOCK_LOOPBACK, internalCidrs: ["172.18.0.0/16"] });
  assert.doesNotThrow(() => assertAddressAllowed("172.18.0.1", "host.docker.internal"));
  assert.throws(() => assertAddressAllowed("172.18.0.1", "azkin-db"), EgressBlockedError);
  assert.throws(() => assertAddressAllowed("169.254.169.254", "host.docker.internal"), EgressBlockedError);
});

test("assertHostAllowed valida IPs literales y nombres resueltos (ping)", async () => {
  await assert.rejects(assertHostAllowed("169.254.169.254"), EgressBlockedError);
  configureEgressPolicy(BLOCK_LOOPBACK);
  await assert.rejects(assertHostAllowed("localhost"), EgressBlockedError);
});

test("UDP: el bind implícito del socket funciona y un destino permitido recibe el datagrama", async () => {
  configureEgressPolicy(PERMISSIVE_EGRESS_POLICY);
  const receiver = dgram.createSocket("udp4");
  await new Promise<void>((resolve) => receiver.bind(0, "127.0.0.1", resolve));
  const port = (receiver.address() as AddressInfo).port;
  const received = new Promise<void>((resolve) => receiver.once("message", () => resolve()));
  const sender = dgram.createSocket({ type: "udp4", lookup: safeUdpLookup });
  try {
    const error = await new Promise<Error | null>((resolve) => sender.send(Buffer.from("x"), port, "localhost", (err) => resolve(err)));
    assert.equal(error, null);
    await received;
  } finally {
    sender.close();
    receiver.close();
  }
});
