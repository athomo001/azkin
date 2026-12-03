// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
/**
 * Integración contra un MongoDB real (QA-044): los secretos quedan cifrados en la colección, los
 * repositorios los devuelven en claro, y el sellado de datos viejos es idempotente.
 * Se omite si no hay AZKIN_TEST_MONGO_URI (ver session-security.integration.test.ts).
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongooseNotificationRepository } from "./mongoose-notification.repository";
import { MongooseMonitorRepository } from "./mongoose-monitor.repository";
import { MongooseBackupRepository } from "./mongoose-backup.repository";
import { NotificationModel } from "../schemas/notification.schema";
import { MonitorModel } from "../schemas/monitor.schema";
import { BackupModel } from "../schemas/backup.schema";
import { StoredSecrets } from "../stored-secrets";
import { reencryptWith, rewriteStoredSecrets, sealPlaintext } from "../rewrite-stored-secrets";
import { FieldCipher } from "../../../security/field-cipher";
import { IBackupPayload } from "../../../../domain/entities/backup";

const MONGO_URI = process.env.AZKIN_TEST_MONGO_URI;
const skip = !MONGO_URI && "AZKIN_TEST_MONGO_URI no configurada";
const KEY = "1".repeat(64);
const NEW_KEY = "2".repeat(64);
const cipher = new FieldCipher(KEY);
const secrets = new StoredSecrets(cipher);
const userId = new mongoose.Types.ObjectId().toString();

before(async () => {
  if (!MONGO_URI) return;
  await mongoose.connect(MONGO_URI.replace(/\/[^/]*$/, "/azkin-test-secrets"));
  await mongoose.connection.dropDatabase();
});

after(async () => {
  if (!MONGO_URI) return;
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test("canales: el webhook queda cifrado en la colección y el repositorio lo devuelve en claro", { skip }, async () => {
  const repo = new MongooseNotificationRepository(secrets);
  const created = await repo.create({ userId, name: "slack", type: "slack", config: { webhookUrl: "https://hooks.slack.com/T/B/x" } });
  const raw = await NotificationModel.collection.findOne({ _id: new mongoose.Types.ObjectId(created.id) });
  assert.ok(FieldCipher.isEncrypted(raw?.config.webhookUrl));
  assert.equal((await repo.findById(created.id))?.config.webhookUrl, "https://hooks.slack.com/T/B/x");

  await repo.update(created.id, { config: { webhookUrl: "https://hooks.slack.com/T/B/y" } });
  const updated = await NotificationModel.collection.findOne({ _id: new mongoose.Types.ObjectId(created.id) });
  assert.ok(FieldCipher.isEncrypted(updated?.config.webhookUrl));
  assert.equal((await repo.findById(created.id))?.config.webhookUrl, "https://hooks.slack.com/T/B/y");
});

test("monitores: SNMP y cabeceras cifrados en la colección, en claro al leer", { skip }, async () => {
  const repo = new MongooseMonitorRepository(secrets);
  const created = await repo.create({
    userId,
    name: "router",
    type: "snmp",
    target: "10.0.0.1",
    interval: 60,
    retries: 0,
    retryInterval: 60,
    snmpCommunity: "comunidad-privada",
    headers: { Authorization: "Bearer abc" },
  } as never);
  const raw = await MonitorModel.collection.findOne({ _id: new mongoose.Types.ObjectId(created.id) });
  assert.ok(FieldCipher.isEncrypted(raw?.snmpCommunity));
  assert.ok(FieldCipher.isEncrypted(raw?.headers.Authorization));

  await repo.update(created.id, { snmpV3AuthKey: "clave-v3" });
  const loaded = await repo.findById(created.id);
  assert.equal(loaded?.snmpCommunity, "comunidad-privada");
  assert.equal(loaded?.snmpV3AuthKey, "clave-v3");
  assert.deepEqual(loaded?.headers, { Authorization: "Bearer abc" });
});

test("respaldos: el payload se guarda como texto cifrado", { skip }, async () => {
  const repo = new MongooseBackupRepository(secrets);
  const payload = { version: "2.0", exportedAt: "x", monitors: [], notifications: [], admins: [], viewers: [] } as unknown as IBackupPayload;
  const created = await repo.create({ userId, strategy: "accumulate", payload });
  const raw = await BackupModel.collection.findOne({ _id: new mongoose.Types.ObjectId(created.id) });
  assert.equal(typeof raw?.payload, "string");
  assert.deepEqual((await repo.findById(created.id))?.payload, payload);
});

test("datos anteriores en claro se sellan al arrancar, una sola vez; la rotación de clave los conserva", { skip }, async () => {
  const { insertedId } = await NotificationModel.collection.insertOne({
    userId: new mongoose.Types.ObjectId(userId),
    name: "viejo",
    type: "telegram",
    config: { botToken: "123:viejo", chatId: "1" },
  });
  await BackupModel.collection.insertOne({ userId: new mongoose.Types.ObjectId(userId), strategy: "accumulate", payload: { version: "2.0" } });

  const first = await rewriteStoredSecrets(sealPlaintext(cipher));
  assert.ok(first.changed >= 2);
  assert.equal((await rewriteStoredSecrets(sealPlaintext(cipher))).changed, 0, "idempotente");

  const raw = await NotificationModel.collection.findOne({ _id: insertedId });
  assert.ok(FieldCipher.isEncrypted(raw?.config.botToken));
  assert.equal(raw?.config.chatId, "1");

  const rotated = await rewriteStoredSecrets(reencryptWith(KEY, NEW_KEY));
  assert.equal(rotated.failed, 0);
  const withNewKey = new MongooseNotificationRepository(new StoredSecrets(new FieldCipher(NEW_KEY)));
  assert.equal((await withNewKey.findById(String(insertedId)))?.config.botToken, "123:viejo");
});
