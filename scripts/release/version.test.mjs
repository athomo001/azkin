// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { bumpFor, increment } from "./version.mjs";

test("feat sube la versión menor; fix y el resto, el parche", () => {
  assert.equal(bumpFor(["fix(api): algo", "chore: limpieza"]), "patch");
  assert.equal(bumpFor(["fix: algo", "feat(ui): pantalla nueva"]), "minor");
});

test("un cambio incompatible sube la mayor", () => {
  assert.equal(bumpFor(["feat(api)!: quita /v0"]), "major");
  assert.equal(bumpFor(["refactor: x\n\nBREAKING CHANGE: cambia el formato del respaldo"]), "major");
});

test("increment reinicia los componentes menores", () => {
  assert.equal(increment("1.5.1", "patch"), "1.5.2");
  assert.equal(increment("1.5.1", "minor"), "1.6.0");
  assert.equal(increment("1.5.1", "major"), "2.0.0");
});
