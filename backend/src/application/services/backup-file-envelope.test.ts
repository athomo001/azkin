// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { decryptBackupFile, encryptBackupFile, isEncryptedBackupFile } from "./backup-file-envelope";
import { ValidationError } from "../../domain/errors/domain-error";

const payload = { version: "2.0", admins: [{ email: "a@azkin.test", passwordHash: "$2a$10$abc" }] };

test("un respaldo cifrado no deja ver su contenido y se abre con la contraseña", async () => {
  const file = await encryptBackupFile(payload, "una-frase-larga-segura");
  assert.ok(isEncryptedBackupFile(file));
  assert.ok(!JSON.stringify(file).includes("passwordHash"));
  assert.deepEqual(await decryptBackupFile(file, "una-frase-larga-segura"), payload);
});

test("contraseña incorrecta, archivo alterado o contraseña corta se rechazan", async () => {
  const file = await encryptBackupFile(payload, "una-frase-larga-segura");
  await assert.rejects(decryptBackupFile(file, "otra-frase-larga-xx"), ValidationError);
  await assert.rejects(decryptBackupFile({ ...file, data: Buffer.from("x").toString("base64") }, "una-frase-larga-segura"), ValidationError);
  await assert.rejects(decryptBackupFile(file, ""), ValidationError);
  await assert.rejects(encryptBackupFile(payload, "corta"), ValidationError);
  const sixChars = await encryptBackupFile(payload, "123456");
  assert.deepEqual(await decryptBackupFile(sixChars, "123456"), payload);
});

test("parámetros de scrypt manipulados en el archivo se rechazan sin derivar la clave", async () => {
  const file = await encryptBackupFile(payload, "una-frase-larga-segura");
  await assert.rejects(decryptBackupFile({ ...file, kdf: { ...file.kdf, N: 2 ** 30 } }, "una-frase-larga-segura"), /no soportado/);
});
