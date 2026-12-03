// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { FieldCipher } from "./field-cipher";
import { StoredSecrets } from "../persistence/mongoose/stored-secrets";
import { reencryptWith, sealPlaintext } from "../persistence/mongoose/rewrite-stored-secrets";

const KEY_A = "a".repeat(64);
const KEY_B = "b".repeat(64);

test("FieldCipher cifra con prefijo, descifra, y deja pasar el texto plano heredado", () => {
  const cipher = new FieldCipher(KEY_A);
  const sealed = cipher.encrypt("xoxb-secreto");
  assert.ok(FieldCipher.isEncrypted(sealed));
  assert.ok(!sealed.includes("xoxb"));
  assert.equal(cipher.decrypt(sealed), "xoxb-secreto");
  assert.equal(cipher.decrypt("plano-viejo"), "plano-viejo");
  assert.equal(cipher.encrypt(sealed), sealed, "no cifra dos veces");
  assert.equal(cipher.encrypt(""), "");
});

test("FieldCipher con otra clave no lanza: devuelve vacío", () => {
  const sealed = new FieldCipher(KEY_A).encrypt("x");
  assert.equal(new FieldCipher(KEY_B).decrypt(sealed), "");
});

test("StoredSecrets cifra solo las claves sensibles del canal y todas las cabeceras", () => {
  const secrets = new StoredSecrets(new FieldCipher(KEY_A));
  const config = secrets.sealNotificationConfig({ webhookUrl: "https://hooks.slack.com/x", chatId: "123" });
  assert.ok(FieldCipher.isEncrypted(config.webhookUrl));
  assert.equal(config.chatId, "123");
  assert.equal(secrets.openNotificationConfig(config).webhookUrl, "https://hooks.slack.com/x");

  const headers = secrets.sealHeaders({ Authorization: "Bearer t" });
  assert.ok(FieldCipher.isEncrypted(headers.Authorization));
  assert.deepEqual(secrets.openHeaders(headers), { Authorization: "Bearer t" });

  const monitor = secrets.sealMonitorFields({ snmpCommunity: "privada", name: "router" });
  assert.ok(FieldCipher.isEncrypted(monitor.snmpCommunity));
  assert.equal(monitor.name, "router");
});

test("StoredSecrets guarda el payload de un respaldo como un único texto cifrado", () => {
  const secrets = new StoredSecrets(new FieldCipher(KEY_A));
  const payload = { version: "2.0", admins: [{ passwordHash: "$2a$..." }] };
  const stored = secrets.sealPayload(payload);
  assert.equal(typeof stored, "string");
  assert.deepEqual(secrets.openPayload(stored), payload);
  assert.deepEqual(secrets.openPayload(payload), payload, "respaldos viejos sin cifrar se siguen leyendo");
});

test("sealPlaintext y reencryptWith: sellar es idempotente y la rotación cambia de clave", () => {
  const seal = sealPlaintext(new FieldCipher(KEY_A));
  const sealed = seal("secreto")!;
  assert.equal(seal(sealed), sealed);

  const rotate = reencryptWith(KEY_A, KEY_B);
  const rotated = rotate(sealed)!;
  assert.equal(new FieldCipher(KEY_B).decrypt(rotated), "secreto");
  assert.equal(rotate(rotated), rotated, "lo que ya está con la clave nueva no se toca");
  assert.equal(reencryptWith("c".repeat(64), KEY_B)(new FieldCipher(KEY_A).encrypt("x")), null, "clave anterior equivocada → falla");
});
