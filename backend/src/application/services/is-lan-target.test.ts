// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { extractTargetHost, isLanTarget } from "./is-lan-target";

test("extractTargetHost obtiene el host de URLs y de hosts sueltos", () => {
  assert.equal(extractTargetHost("https://172.16.171.20:8006/"), "172.16.171.20");
  assert.equal(extractTargetHost("http://[fd00::1]:8080/x"), "fd00::1");
  assert.equal(extractTargetHost("192.168.1.10"), "192.168.1.10");
  assert.equal(extractTargetHost("nas.lan:5000"), "nas.lan");
  assert.equal(extractTargetHost("fe80::1"), "fe80::1");
  assert.equal(extractTargetHost(""), "");
});

test("isLanTarget reconoce objetivos de red local (casos del reporte: iLO y Proxmox)", () => {
  assert.equal(isLanTarget({ target: "https://172.16.171.40/" }), true);
  assert.equal(isLanTarget({ target: "https://172.16.171.20:8006" }), true);
  assert.equal(isLanTarget({ target: "10.0.0.5" }), true);
  assert.equal(isLanTarget({ target: "http://localhost:3000" }), true);
  assert.equal(isLanTarget({ target: "169.254.1.1" }), true);
  assert.equal(isLanTarget({ target: "100.101.102.103" }), true);
  assert.equal(isLanTarget({ target: "fd12:3456::1" }), true);
  assert.equal(isLanTarget({ target: "servidor01" }), true);
  assert.equal(isLanTarget({ target: "https://nas.local/" }), true);
  assert.equal(isLanTarget({ target: "proxmox.casinos.internal" }), true);
});

test("isLanTarget trata como públicos los dominios e IPs de Internet", () => {
  assert.equal(isLanTarget({ target: "https://www.google.cl" }), false);
  assert.equal(isLanTarget({ target: "8.8.8.8" }), false);
  assert.equal(isLanTarget({ target: "https://172.32.0.1/" }), false);
  assert.equal(isLanTarget({ target: "2001:4860:4860::8888" }), false);
});

test("isLanTarget respeta sameHostAsAzkin aunque el target sea un dominio público", () => {
  assert.equal(isLanTarget({ target: "https://azkin.miempresa.com", sameHostAsAzkin: true }), true);
});
