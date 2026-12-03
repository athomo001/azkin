// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
/** Integración contra MongoDB real (QA-046). Se omite si no hay AZKIN_TEST_MONGO_URI. */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongooseAttemptThrottleRepository } from "./mongoose-attempt-throttle.repository";
import { AttemptThrottleModel } from "../schemas/attempt-throttle.schema";
import { LOGIN_ATTEMPT_POLICY, PASSWORD_RESET_EMAIL_POLICY } from "../../../../application/services/attempt-throttle";

const MONGO_URI = process.env.AZKIN_TEST_MONGO_URI;
const skip = !MONGO_URI && "AZKIN_TEST_MONGO_URI no configurada";

before(async () => {
  if (!MONGO_URI) return;
  await mongoose.connect(MONGO_URI.replace(/\/[^/]*$/, "/azkin-test-throttle"));
  await mongoose.connection.dropDatabase();
  await AttemptThrottleModel.syncIndexes();
});

after(async () => {
  if (!MONGO_URI) return;
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test("una ráfaga en paralelo contra una cuenta solo deja pasar los intentos libres más uno", { skip }, async () => {
  const repo = new MongooseAttemptThrottleRepository();
  const now = new Date();
  const decisions = await Promise.all(Array.from({ length: 50 }, () => repo.consume("login-user:rafaga", LOGIN_ATTEMPT_POLICY, now)));
  assert.equal(decisions.filter((d) => d.allowed).length, LOGIN_ATTEMPT_POLICY.freeAttempts + 1);
  const blocked = decisions.find((d) => !d.allowed);
  assert.ok(blocked && !blocked.allowed && blocked.retryAfterMs > 59_000 && blocked.retryAfterMs <= 60_000);
});

test("la espera se duplica en cada intento posterior y tiene tope", { skip }, async () => {
  const repo = new MongooseAttemptThrottleRepository();
  let now = new Date();
  const waits: number[] = [];
  for (let i = 0; i < 10; i++) {
    assert.ok((await repo.consume("login-user:espera", LOGIN_ATTEMPT_POLICY, now)).allowed);
    const doc = await AttemptThrottleModel.findOne({ key: "login-user:espera" }).lean();
    const wait = doc!.lockedUntil ? doc!.lockedUntil.getTime() - now.getTime() : 0;
    waits.push(wait / 60_000);
    now = new Date(now.getTime() + wait);
  }
  assert.deepEqual(waits, [0, 0, 0, 0, 1, 2, 4, 8, 15, 15]);
});

test("reset borra el contador y el índice TTL existe", { skip }, async () => {
  const repo = new MongooseAttemptThrottleRepository();
  const now = new Date();
  await repo.consume("password-reset:x", PASSWORD_RESET_EMAIL_POLICY, now);
  assert.equal((await repo.consume("password-reset:x", PASSWORD_RESET_EMAIL_POLICY, now)).allowed, false);
  await repo.reset("password-reset:x");
  assert.equal((await repo.consume("password-reset:x", PASSWORD_RESET_EMAIL_POLICY, now)).allowed, true);
  const ttl = (await AttemptThrottleModel.collection.indexes()).find((i) => i.key.expiresAt === 1);
  assert.equal(ttl?.expireAfterSeconds, 0);
});
