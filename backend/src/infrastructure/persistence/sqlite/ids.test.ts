// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { Types } from "mongoose";
import { idTimestamp, isValidId, newId, normalizeId } from "./ids";

test("newId genera 24 caracteres hexadecimales en minúsculas", () => {
  for (let i = 0; i < 100; i++) assert.match(newId(), /^[0-9a-f]{24}$/);
});

test("newId no repite y ordena por creación dentro del mismo segundo", () => {
  const now = Date.UTC(2026, 11, 11, 12, 0, 0);
  const ids = Array.from({ length: 10_000 }, () => newId(now));
  assert.equal(new Set(ids).size, ids.length);
  // El contador da vuelta a los 2^24: en 10.000 IDs seguidos el orden solo puede romperse una vez.
  let descents = 0;
  for (let i = 1; i < ids.length; i++) if (ids[i] < ids[i - 1]) descents++;
  assert.ok(descents <= 1);
});

test("un ID más nuevo ordena después que uno más viejo", () => {
  assert.ok(newId(Date.UTC(2026, 0, 1)) < newId(Date.UTC(2026, 0, 2)));
});

test("la fecha del ID es la de creación, con precisión de segundos", () => {
  const now = Date.UTC(2026, 11, 11, 15, 30, 45, 999);
  assert.equal(idTimestamp(newId(now)).getTime(), Date.UTC(2026, 11, 11, 15, 30, 45));
});

test("compatible con ObjectId de MongoDB: se lee igual y codifica la misma fecha", () => {
  const now = Date.UTC(2026, 5, 1, 8, 0, 0);
  const id = newId(now);
  const objectId = new Types.ObjectId(id);
  assert.equal(objectId.toHexString(), id);
  assert.equal(objectId.getTimestamp().getTime(), idTimestamp(id).getTime());

  const fromMongo = new Types.ObjectId().toHexString();
  assert.ok(isValidId(fromMongo));
  assert.equal(normalizeId(fromMongo), fromMongo);
});

test("isValidId acepta lo mismo que Types.ObjectId.isValid para textos de 24 caracteres", () => {
  const cases = [
    "507f1f77bcf86cd799439011",
    "507F1F77BCF86CD799439011",
    "000000000000000000000002",
    "507f1f77bcf86cd79943901g",
    "507f1f77bcf86cd79943901 ",
    "zzzzzzzzzzzzzzzzzzzzzzzz",
  ];
  for (const value of cases) assert.equal(isValidId(value), Types.ObjectId.isValid(value), value);
});

test("isValidId rechaza lo que no es un ID de 24 hex", () => {
  for (const value of ["", "507f1f77bcf86cd79943901", "507f1f77bcf86cd7994390111", "abcdefghijkl", 123, null, undefined, {}]) {
    assert.equal(isValidId(value), false, String(value));
  }
});

test("normalizeId pasa a minúsculas y devuelve null si no es válido", () => {
  assert.equal(normalizeId("507F1F77BCF86CD799439011"), "507f1f77bcf86cd799439011");
  assert.equal(normalizeId("no-es-un-id"), null);
});
