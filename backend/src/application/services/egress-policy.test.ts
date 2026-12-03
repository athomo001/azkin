// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EgressPolicy,
  PERMISSIVE_EGRESS_POLICY,
  alwaysBlockedTargetReason,
  egressBlockReason,
  isValidCidr,
  normalizeIp,
} from "./egress-policy";

const policy = (overrides: Partial<EgressPolicy> = {}): EgressPolicy => ({ ...PERMISSIVE_EGRESS_POLICY, ...overrides });

test("bloquea siempre la metadata de la nube y link-local, incluso con la política permisiva", () => {
  for (const ip of ["169.254.169.254", "169.254.0.1", "100.100.100.200", "fd00:ec2::254", "fe80::1", "0.0.0.0", "224.0.0.1", "255.255.255.255"]) {
    assert.ok(egressBlockReason(ip, PERMISSIVE_EGRESS_POLICY), `${ip} debería estar bloqueada`);
  }
});

test("la metadata no se evade con IPv6 mapeada, hexadecimal ni NAT64", () => {
  for (const ip of ["::ffff:169.254.169.254", "::ffff:a9fe:a9fe", "64:ff9b::a9fe:a9fe", "[::ffff:169.254.169.254]"]) {
    assert.ok(egressBlockReason(ip, PERMISSIVE_EGRESS_POLICY), `${ip} debería estar bloqueada`);
  }
});

test("por defecto permite la LAN, el loopback y las IPs públicas (monitoreo normal)", () => {
  for (const ip of ["192.168.1.10", "10.0.0.5", "172.20.3.4", "100.64.1.1", "127.0.0.1", "::1", "8.8.8.8", "2606:4700::1111"]) {
    assert.equal(egressBlockReason(ip, PERMISSIVE_EGRESS_POLICY), null, `${ip} debería estar permitida`);
  }
});

test("blockLoopback y blockPrivate cierran sus rangos", () => {
  assert.ok(egressBlockReason("127.0.0.1", policy({ blockLoopback: true })));
  assert.ok(egressBlockReason("::ffff:127.0.0.1", policy({ blockLoopback: true })));
  assert.ok(egressBlockReason("192.168.1.10", policy({ blockPrivate: true })));
  assert.ok(egressBlockReason("fd12:3456::1", policy({ blockPrivate: true })));
  assert.equal(egressBlockReason("8.8.8.8", policy({ blockLoopback: true, blockPrivate: true })), null);
});

test("la red interna del contenedor se bloquea salvo para host.docker.internal", () => {
  const p = policy({ blockLoopback: true, internalCidrs: ["172.18.0.0/16"] });
  assert.ok(egressBlockReason("172.18.0.3", p));
  assert.equal(egressBlockReason("172.18.0.1", p, { isHostGateway: true }), null);
  assert.ok(egressBlockReason("169.254.169.254", p, { isHostGateway: true }), "la metadata no tiene excepción");
});

test("los CIDRs del operador se aplican sin excepciones", () => {
  const p = policy({ extraCidrs: ["203.0.113.0/24"] });
  assert.ok(egressBlockReason("203.0.113.9", p));
  assert.ok(egressBlockReason("203.0.113.9", p, { isHostGateway: true }));
});

test("rechaza lo que no es una IP", () => {
  assert.ok(egressBlockReason("not-an-ip", PERMISSIVE_EGRESS_POLICY));
  assert.equal(normalizeIp("example.com"), null);
});

test("isValidCidr", () => {
  assert.ok(isValidCidr("10.0.0.0/8"));
  assert.ok(isValidCidr("2001:db8::/32"));
  assert.equal(isValidCidr("10.0.0.0"), false);
  assert.equal(isValidCidr("10.0.0.0/33"), false);
  assert.equal(isValidCidr("foo/8"), false);
});

test("alwaysBlockedTargetReason valida URLs y hosts sueltos sin tocar hostnames", () => {
  assert.ok(alwaysBlockedTargetReason("http://169.254.169.254/latest/meta-data/"));
  assert.ok(alwaysBlockedTargetReason("http://[::ffff:169.254.169.254]/"));
  assert.ok(alwaysBlockedTargetReason("169.254.169.254"));
  assert.equal(alwaysBlockedTargetReason("http://192.168.1.10:8080/"), null);
  assert.equal(alwaysBlockedTargetReason("https://metadata.example.com/"), null);
});
