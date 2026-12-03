// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeInstanceUrl, isInsecureFederationUrl } from "./normalize-instance-url";

test("normalizeInstanceUrl antepone https:// a una IP o dominio simple sin esquema", () => {
  assert.equal(normalizeInstanceUrl("203.0.113.5"), "https://203.0.113.5");
  assert.equal(normalizeInstanceUrl("mi-azkin.miempresa.cl"), "https://mi-azkin.miempresa.cl");
});

test("normalizeInstanceUrl antepone http:// si se especifica un puerto de desarrollo/HTTP o localhost sin esquema", () => {
  assert.equal(normalizeInstanceUrl("192.168.1.50:3000"), "http://192.168.1.50:3000");
  assert.equal(normalizeInstanceUrl("localhost:3000"), "http://localhost:3000");
  assert.equal(normalizeInstanceUrl("localhost"), "http://localhost");
});

test("normalizeInstanceUrl deja igual una URL que ya trae esquema", () => {
  assert.equal(normalizeInstanceUrl("https://mi-azkin.miempresa.cl"), "https://mi-azkin.miempresa.cl");
  assert.equal(normalizeInstanceUrl("http://203.0.113.5:8080"), "http://203.0.113.5:8080");
});

test("normalizeInstanceUrl recorta espacios en blanco", () => {
  assert.equal(normalizeInstanceUrl("  203.0.113.5  "), "https://203.0.113.5");
});

test("isInsecureFederationUrl (AZ-066): true para http:// en una dirección pública real", () => {
  assert.equal(isInsecureFederationUrl("http://203.0.113.5"), true);
  assert.equal(isInsecureFederationUrl("http://mi-azkin.miempresa.cl"), true);
});

test("isInsecureFederationUrl (AZ-066): false para https:// y para http:// en localhost/puertos de desarrollo", () => {
  assert.equal(isInsecureFederationUrl("https://mi-azkin.miempresa.cl"), false);
  assert.equal(isInsecureFederationUrl("http://localhost:3000"), false);
  assert.equal(isInsecureFederationUrl("http://192.168.1.50:3000"), false);
});
