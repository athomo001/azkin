// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromBool, fromJson, fromMs, fromMsRequired, toBool, toJson, toMs } from "./convert";

test("fechas: ida y vuelta sin perder milisegundos", () => {
  const date = new Date("2026-12-11T15:30:45.123Z");
  assert.equal(toMs(date), Date.UTC(2026, 11, 11, 15, 30, 45, 123));
  assert.equal(fromMs(toMs(date))?.toISOString(), date.toISOString());
  assert.equal(fromMs(BigInt(date.getTime()))?.toISOString(), date.toISOString());
});

test("fechas: null y undefined se guardan como NULL", () => {
  assert.equal(toMs(null), null);
  assert.equal(toMs(undefined), null);
  assert.equal(fromMs(null), null);
});

test("fechas: una fecha inválida o un valor que no es número es un error", () => {
  assert.throws(() => toMs(new Date("no es fecha")), /inválida/);
  assert.throws(() => fromMs("2026-12-11"), /milisegundos/);
  assert.throws(() => fromMsRequired(null), /obligatoria/);
});

test("booleanos como 0/1", () => {
  assert.equal(toBool(true), 1);
  assert.equal(toBool(false), 0);
  assert.equal(toBool(undefined), 0);
  assert.equal(fromBool(1), true);
  assert.equal(fromBool(1n), true);
  assert.equal(fromBool(0), false);
  assert.equal(fromBool(null), false);
});

test("JSON: ida y vuelta, NULL usa el valor por defecto y un JSON roto es un error", () => {
  const value = { tags: ["a", "b"], nested: { n: 1 }, empty: null };
  assert.deepEqual(fromJson(toJson(value), {}), value);
  assert.equal(toJson(undefined), "null");
  assert.deepEqual(fromJson(null, []), []);
  assert.throws(() => fromJson("{roto", {}));
  assert.throws(() => fromJson(12, {}), /texto JSON/);
});
