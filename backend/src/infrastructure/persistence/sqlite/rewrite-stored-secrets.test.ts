// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { openTestDb } from "../../../test-support/sqlite-test-db";
import { FieldCipher } from "../../security/field-cipher";
import { StoredSecrets } from "../stored-secrets";
import { IBackupPayload } from "../../../domain/entities/backup";
import { reencryptWith, rewriteStoredSecrets, sealPlaintext } from "./rewrite-stored-secrets";
import { SqliteDb } from "./sqlite-db";
import { SqliteNotificationRepository } from "./repositories/sqlite-notification.repository";
import { SqliteMonitorRepository } from "./repositories/sqlite-monitor.repository";
import { SqliteBackupRepository } from "./repositories/sqlite-backup.repository";

const KEY = "1".repeat(64);
const NEW_KEY = "2".repeat(64);
const ADMIN = "507f1f77bcf86cd799439011";
const PAYLOAD = { version: "2.0", monitors: [] } as unknown as IBackupPayload;

/** Datos como los deja una instancia sin clave de cifrado (o la migración desde 1.x): todo en claro. */
async function seedPlaintext(db: SqliteDb): Promise<{ channelId: string; monitorId: string; backupId: string }> {
  const channel = await new SqliteNotificationRepository(db).create({
    userId: ADMIN, name: "tg", type: "telegram", config: { botToken: "123:viejo", chatId: "1" },
  });
  const monitor = await new SqliteMonitorRepository(db).create({
    userId: ADMIN, name: "snmp", type: "snmp", target: "10.0.0.1", interval: 60, retries: 0, retryInterval: 60, group: null, tags: [],
    notificationIds: [], snmpCommunity: "privada", headers: { Authorization: "Bearer t" },
  });
  const backup = await new SqliteBackupRepository(db).create({ userId: ADMIN, strategy: "accumulate", payload: PAYLOAD });
  return { channelId: channel.id, monitorId: monitor.id, backupId: backup.id };
}

test("sellado: cifra canales, SNMP, cabeceras y respaldos en claro, una sola vez", async () => {
  const db = openTestDb();
  try {
    const ids = await seedPlaintext(db);
    const cipher = new FieldCipher(KEY);

    const dry = rewriteStoredSecrets(db, sealPlaintext(cipher), true);
    assert.equal(dry.changed, 4); // botToken, snmp_community, cabecera Authorization, payload
    assert.equal(db.get<{ config: string }>("SELECT config FROM notifications")!.config.includes("123:viejo"), true, "dry-run no escribe");

    assert.deepEqual(rewriteStoredSecrets(db, sealPlaintext(cipher)), { changed: 4, failed: 0 });
    assert.deepEqual(rewriteStoredSecrets(db, sealPlaintext(cipher)), { changed: 0, failed: 0 }, "idempotente");

    const config = JSON.parse(db.get<{ config: string }>("SELECT config FROM notifications")!.config) as Record<string, string>;
    assert.ok(FieldCipher.isEncrypted(config.botToken));
    assert.equal(config.chatId, "1");
    const monitorRow = db.get<{ snmp_community: string; snmp_v3_auth_key: string; headers: string }>("SELECT snmp_community, snmp_v3_auth_key, headers FROM monitors")!;
    assert.ok(FieldCipher.isEncrypted(monitorRow.snmp_community));
    assert.equal(monitorRow.snmp_v3_auth_key, "", "los vacíos no se tocan");
    assert.ok(FieldCipher.isEncrypted((JSON.parse(monitorRow.headers) as Record<string, string>).Authorization));
    assert.ok(FieldCipher.isEncrypted(JSON.parse(db.get<{ payload: string }>("SELECT payload FROM backups")!.payload)));

    const secrets = new StoredSecrets(cipher);
    assert.equal((await new SqliteNotificationRepository(db, secrets).findById(ids.channelId))?.config.botToken, "123:viejo");
    const monitor = await new SqliteMonitorRepository(db, secrets).findById(ids.monitorId);
    assert.equal(monitor?.snmpCommunity, "privada");
    assert.deepEqual(monitor?.headers, { Authorization: "Bearer t" });
    assert.deepEqual((await new SqliteBackupRepository(db, secrets).findById(ids.backupId))?.payload, PAYLOAD);
  } finally {
    db.close();
  }
});

test("rotación de clave: todo pasa a la clave nueva y una segunda pasada no cambia nada", async () => {
  const db = openTestDb();
  try {
    const ids = await seedPlaintext(db);
    rewriteStoredSecrets(db, sealPlaintext(new FieldCipher(KEY)));

    assert.deepEqual(rewriteStoredSecrets(db, reencryptWith(KEY, NEW_KEY)), { changed: 4, failed: 0 });
    assert.deepEqual(rewriteStoredSecrets(db, reencryptWith(KEY, NEW_KEY)), { changed: 0, failed: 0 });

    const secrets = new StoredSecrets(new FieldCipher(NEW_KEY));
    assert.equal((await new SqliteNotificationRepository(db, secrets).findById(ids.channelId))?.config.botToken, "123:viejo");
    assert.equal((await new SqliteMonitorRepository(db, secrets).findById(ids.monitorId))?.snmpCommunity, "privada");
    assert.deepEqual((await new SqliteBackupRepository(db, secrets).findById(ids.backupId))?.payload, PAYLOAD);

    // Con una clave que no corresponde, cuenta fallas y no escribe nada a medias.
    const wrong = rewriteStoredSecrets(db, reencryptWith("3".repeat(64), "4".repeat(64)));
    assert.equal(wrong.failed, 4);
  } finally {
    db.close();
  }
});
