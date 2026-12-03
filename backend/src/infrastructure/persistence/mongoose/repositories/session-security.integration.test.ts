// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
/**
 * Integración contra un MongoDB real (QA-041 / QA-043): atomicidad de la rotación de sesiones y
 * del consumo del token de recuperación, e índices. Se omite si no hay AZKIN_TEST_MONGO_URI.
 *
 *   docker run --rm -d -p 127.0.0.1:27099:27017 mongo:8
 *   AZKIN_TEST_MONGO_URI=mongodb://127.0.0.1:27099/azkin-test pnpm test
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongooseAuthSessionRepository } from "./mongoose-auth-session.repository";
import { MongooseUserRepository } from "./mongoose-user.repository";
import { AuthSessionModel } from "../schemas/auth-session.schema";
import { UserModel } from "../schemas/user.schema";

const MONGO_URI = process.env.AZKIN_TEST_MONGO_URI;
const skip = !MONGO_URI && "AZKIN_TEST_MONGO_URI no configurada";

before(async () => {
  if (!MONGO_URI) return;
  await mongoose.connect(MONGO_URI);
  await mongoose.connection.dropDatabase();
  await AuthSessionModel.syncIndexes();
  await UserModel.syncIndexes();
});

after(async () => {
  if (!MONGO_URI) return;
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

const userId = new mongoose.Types.ObjectId().toString();
const inOneHour = () => new Date(Date.now() + 3_600_000);

test("sesiones: de dos rotaciones simultáneas con el mismo jti, solo una gana", { skip }, async () => {
  const repo = new MongooseAuthSessionRepository();
  const session = await repo.create({ userId, currentJti: "jti-0", expiresAt: inOneHour(), userAgent: null, ip: null });
  assert.ok(session);

  const results = await Promise.all(
    Array.from({ length: 5 }, (_, i) => repo.rotate(session.id, "jti-0", `jti-${i + 1}`, inOneHour())),
  );

  assert.equal(results.filter(Boolean).length, 1);
  const current = await repo.findActiveById(session.id);
  assert.equal(current?.previousJti, "jti-0");
});

test("sesiones: un refresh token antiguo se canjea una sola vez (índice único parcial)", { skip }, async () => {
  const repo = new MongooseAuthSessionRepository();
  const base = { userId, currentJti: "x", expiresAt: inOneHour(), userAgent: null, ip: null };
  const [a, b] = await Promise.all([repo.create({ ...base, legacyTokenHash: "h1" }), repo.create({ ...base, legacyTokenHash: "h1" })]);
  assert.equal([a, b].filter(Boolean).length, 1);
  assert.ok(await repo.findActiveByLegacyTokenHash("h1"));
  // Las sesiones normales no chocan entre sí por no tener legacyTokenHash.
  assert.ok(await repo.create(base));
  assert.ok(await repo.create(base));
});

test("sesiones: una vencida no se encuentra ni rota; deleteAllForUser cierra todas", { skip }, async () => {
  const repo = new MongooseAuthSessionRepository();
  const expired = await repo.create({ userId, currentJti: "old", expiresAt: new Date(Date.now() - 1000), userAgent: null, ip: null });
  assert.equal(await repo.findActiveById(expired!.id), null);
  assert.equal(await repo.rotate(expired!.id, "old", "new", inOneHour()), null);

  assert.ok((await repo.deleteAllForUser(userId)) >= 1);
  assert.equal(await AuthSessionModel.countDocuments({ userId }), 0);
});

test("sesiones: la colección tiene el índice TTL sobre expiresAt", { skip }, async () => {
  const indexes = await AuthSessionModel.collection.indexes();
  const ttl = indexes.find((index) => index.key.expiresAt === 1);
  assert.equal(ttl?.expireAfterSeconds, 0);
});

test("recuperación: de dos consumos simultáneos del mismo token, solo uno obtiene la cuenta", { skip }, async () => {
  const users = new MongooseUserRepository();
  const doc = await UserModel.create({ email: "reset@azkin.test", passwordHash: "x", role: "admin" });
  await users.setPasswordResetToken(String(doc._id), "hash-1", inOneHour());

  const results = await Promise.all(Array.from({ length: 5 }, () => users.consumePasswordResetToken("hash-1")));

  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(await users.consumePasswordResetToken("hash-1"), null);
});

test("recuperación: un token vencido no se consume", { skip }, async () => {
  const users = new MongooseUserRepository();
  const doc = await UserModel.create({ email: "vencido@azkin.test", passwordHash: "x", role: "admin" });
  await users.setPasswordResetToken(String(doc._id), "hash-2", new Date(Date.now() - 1000));
  assert.equal(await users.consumePasswordResetToken("hash-2"), null);
});

test("incrementTokenVersion invalida los tokens emitidos", { skip }, async () => {
  const users = new MongooseUserRepository();
  const doc = await UserModel.create({ email: "tv@azkin.test", passwordHash: "x", role: "admin" });
  await users.incrementTokenVersion(String(doc._id));
  assert.equal((await users.findById(String(doc._id)))?.tokenVersion, 1);
});
