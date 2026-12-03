// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderTemplate, sampleTemplateContext } from "./template-renderer";

test("renderTemplate sustituye variables conocidas", () => {
  const rendered = renderTemplate("{{monitor}} está {{status}}", sampleTemplateContext());
  assert.equal(rendered, "Monitor de ejemplo está DOWN");
});

test("renderTemplate deja intacta una variable desconocida sin romper el resto", () => {
  const rendered = renderTemplate("{{monitor}} / {{campoInexistente}}", sampleTemplateContext());
  assert.equal(rendered, "Monitor de ejemplo / {{campoInexistente}}");
});
