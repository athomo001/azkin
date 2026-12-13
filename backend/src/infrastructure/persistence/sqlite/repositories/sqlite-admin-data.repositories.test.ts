// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { openTestDb } from "../../../../test-support/sqlite-test-db";
import { FieldCipher } from "../../../security/field-cipher";
import { StoredSecrets } from "../../stored-secrets";
import { SqliteDb } from "../sqlite-db";
import { SqliteApiKeyRepository } from "./sqlite-api-key.repository";
import { SqliteBackupRepository } from "./sqlite-backup.repository";
import { SqliteNotificationRepository } from "./sqlite-notification.repository";
import { IBackupPayload } from "../../../../domain/entities/backup";

const KEY = "a".repeat(64);
const ADMIN = "507f1f77bcf86cd799439011";
const OTHER_ADMIN = "507f1f77bcf86cd799439012";

async function withDb(fn: (db: SqliteDb, clock: { now: number }) => Promise<void>): Promise<void> {
  const db = openTestDb();
  const clock = { now: Date.UTC(2026, 11, 11, 10, 0, 0) };
  try {
    await fn(db, clock);
  } finally {
    db.close();
  }
}

// ── API keys ────────────────────────────────────────────────────────────────────────────────

test("API keys: crear, buscar por hash y listar por admin de la más nueva a la más vieja", async () => {
  await withDb(async (db, clock) => {
    const repo = new SqliteApiKeyRepository(db, () => clock.now);
    const first = await repo.create({ adminId: ADMIN, name: "Grafana", keyHash: "h1", keyPrefix: "azk_1234", scopes: ["read"] });
    clock.now += 1000;
    const second = await repo.create({ adminId: ADMIN, name: "Script", keyHash: "h2", keyPrefix: "azk_5678", scopes: ["read", "write"] as never });
    await repo.create({ adminId: OTHER_ADMIN, name: "Otro", keyHash: "h3", keyPrefix: "azk_9999", scopes: ["read"] });

    assert.match(first.id, /^[0-9a-f]{24}$/);
    assert.deepEqual(first.scopes, ["read"]);
    assert.equal(first.lastUsedAt, null);
    assert.equal(first.revokedAt, null);
    assert.equal(first.createdAt.getTime(), Date.UTC(2026, 11, 11, 10, 0, 0));

    assert.equal((await repo.findByHash("h2"))?.id, second.id);
    assert.equal(await repo.findByHash("no-existe"), null);
    assert.deepEqual((await repo.findAllByAdmin(ADMIN)).map((k) => k.name), ["Script", "Grafana"]);
    assert.deepEqual(await repo.findAllByAdmin("no-es-id"), []);
  });
});

test("API keys: el hash es único", async () => {
  await withDb(async (db) => {
    const repo = new SqliteApiKeyRepository(db);
    await repo.create({ adminId: ADMIN, name: "a", keyHash: "h", keyPrefix: "p", scopes: ["read"] });
    await assert.rejects(repo.create({ adminId: ADMIN, name: "b", keyHash: "h", keyPrefix: "p", scopes: ["read"] }), /UNIQUE/);
  });
});

test("API keys: revocar solo la propia, una vez, y deja de encontrarse por hash", async () => {
  await withDb(async (db, clock) => {
    const repo = new SqliteApiKeyRepository(db, () => clock.now);
    const key = await repo.create({ adminId: ADMIN, name: "a", keyHash: "h", keyPrefix: "p", scopes: ["read"] });
    assert.equal(await repo.revoke(OTHER_ADMIN, key.id), false);
    assert.equal(await repo.revoke(ADMIN, "no-es-id"), false);
    assert.equal(await repo.revoke(ADMIN, key.id.toUpperCase()), true);
    assert.equal(await repo.revoke(ADMIN, key.id), false);
    assert.equal(await repo.findByHash("h"), null);
    assert.equal((await repo.findAllByAdmin(ADMIN))[0].revokedAt?.getTime(), clock.now);
  });
});

test("API keys: touchLastUsed, borrar solo la propia y borrar todas", async () => {
  await withDb(async (db, clock) => {
    const repo = new SqliteApiKeyRepository(db, () => clock.now);
    const key = await repo.create({ adminId: ADMIN, name: "a", keyHash: "h1", keyPrefix: "p", scopes: ["read"] });
    await repo.create({ adminId: OTHER_ADMIN, name: "b", keyHash: "h2", keyPrefix: "p", scopes: ["read"] });
    clock.now += 5000;
    await repo.touchLastUsed(key.id);
    assert.equal((await repo.findByHash("h1"))?.lastUsedAt?.getTime(), clock.now);

    assert.equal(await repo.delete(OTHER_ADMIN, key.id), false);
    assert.equal(await repo.delete(ADMIN, key.id), true);
    assert.equal(await repo.deleteAll(), 1);
  });
});

// ── Canales de notificación ─────────────────────────────────────────────────────────────────

test("canales: valores por defecto al crear y secretos sellados en la base", async () => {
  await withDb(async (db) => {
    const repo = new SqliteNotificationRepository(db, new StoredSecrets(new FieldCipher(KEY)));
    const channel = await repo.create({
      userId: ADMIN,
      name: "  Slack Ops  ",
      type: "slack",
      config: { webhookUrl: "https://hooks.slack.com/services/T/B/secreto" },
    });
    assert.equal(channel.name, "Slack Ops");
    assert.equal(channel.isActive, true);
    assert.equal(channel.events, "all");
    assert.deepEqual(channel.templates, {});
    assert.equal(channel.config.webhookUrl, "https://hooks.slack.com/services/T/B/secreto");

    const stored = db.get<{ config: string }>("SELECT config FROM notifications WHERE id = ?", [channel.id])!.config;
    assert.ok(!stored.includes("secreto"), "el webhook no debe quedar en claro en la base");
    assert.deepEqual(await repo.findById(channel.id), channel);
  });
});

test("canales: update cambia solo lo que viene y actualiza la fecha", async () => {
  await withDb(async (db, clock) => {
    const repo = new SqliteNotificationRepository(db, undefined, () => clock.now);
    const channel = await repo.create({
      userId: ADMIN,
      name: "Correo",
      type: "email",
      config: { emails: ["ops@azkin.local"] },
      events: ["DOWN", "RECOVERED"],
      templates: { DOWN: { subject: "Caído", body: "{{name}} caído" } },
    });
    clock.now += 60_000;
    const updated = await repo.update(channel.id, { isActive: false, events: "all" });
    assert.equal(updated?.isActive, false);
    assert.equal(updated?.events, "all");
    assert.equal(updated?.name, "Correo");
    assert.deepEqual(updated?.config, { emails: ["ops@azkin.local"] });
    assert.deepEqual(updated?.templates, { DOWN: { subject: "Caído", body: "{{name}} caído" } });
    assert.equal(updated?.updatedAt.getTime(), clock.now);
    assert.equal(updated?.createdAt.getTime(), channel.createdAt.getTime());

    assert.equal(await repo.update("507f1f77bcf86cd799439099", { name: "x" }), null);
    assert.equal(await repo.update("no-es-id", { name: "x" }), null);
  });
});

test("canales: findAll en orden de creación, borrar uno y borrar todos", async () => {
  await withDb(async (db) => {
    const repo = new SqliteNotificationRepository(db);
    const a = await repo.create({ userId: ADMIN, name: "A", type: "webhook", config: {} });
    await repo.create({ userId: ADMIN, name: "B", type: "discord", config: {} });
    assert.deepEqual((await repo.findAll()).map((c) => c.name), ["A", "B"]);
    assert.equal(await repo.delete(a.id), true);
    assert.equal(await repo.delete(a.id), false);
    assert.equal(await repo.findById("no-es-id"), null);
    assert.equal(await repo.deleteAll(), 1);
  });
});

// ── Respaldos ───────────────────────────────────────────────────────────────────────────────

const PAYLOAD = { version: 1, monitors: [{ name: "web", headers: { Authorization: "Bearer secreto" } }] } as unknown as IBackupPayload;

test("respaldos: con cifrado el payload completo queda sellado y se lee igual", async () => {
  await withDb(async (db) => {
    const repo = new SqliteBackupRepository(db, new StoredSecrets(new FieldCipher(KEY)));
    const backup = await repo.create({ userId: ADMIN, strategy: "replace", payload: PAYLOAD });
    const stored = db.get<{ payload: string }>("SELECT payload FROM backups WHERE id = ?", [backup.id])!.payload;
    assert.ok(!stored.includes("secreto"));
    assert.equal(typeof JSON.parse(stored), "string");
    assert.deepEqual((await repo.findById(backup.id))?.payload, PAYLOAD);
  });
});

test("respaldos: sin cifrado se guarda el JSON tal cual; lista del más nuevo al más viejo", async () => {
  await withDb(async (db, clock) => {
    const repo = new SqliteBackupRepository(db, undefined, () => clock.now);
    const old = await repo.create({ userId: ADMIN, strategy: "accumulate", payload: PAYLOAD });
    clock.now += 1000;
    const recent = await repo.create({ userId: ADMIN, strategy: "replace", payload: PAYLOAD });
    assert.deepEqual(JSON.parse(db.get<{ payload: string }>("SELECT payload FROM backups WHERE id = ?", [old.id])!.payload), PAYLOAD);
    assert.deepEqual((await repo.findAll()).map((b) => b.id), [recent.id, old.id]);
    assert.equal(await repo.deleteById("no-es-id"), false);
    assert.equal(await repo.deleteById(old.id), true);
    assert.equal(await repo.deleteAll(), 1);
  });
});
