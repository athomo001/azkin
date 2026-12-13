// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import { parseReencryptCliOptions } from "./reencrypt-federation-cli";
import { resolveTlsEncryptionKey } from "../infrastructure/config/resolve-tls-encryption-key";

const KEY_A = crypto.randomBytes(32).toString("hex");
const KEY_B = crypto.randomBytes(32).toString("hex");

test("post-reinicio — usa --old-jwt-secret y toma la nueva AZKIN_TLS_ENCRYPTION_KEY del entorno", () => {
  const opts = parseReencryptCliOptions(["--old-jwt-secret", "jwt-viejo"], {
    AZKIN_JWT_SECRET: "jwt-nuevo",
    AZKIN_TLS_ENCRYPTION_KEY: KEY_B,
  });

  assert.equal(opts.oldKeyHex, resolveTlsEncryptionKey(undefined, "jwt-viejo").value);
  assert.equal(opts.newKeyHex, KEY_B);
  assert.equal(opts.dryRun, false);
});

test("pre-reinicio — usa --new-key y deriva la clave anterior del entorno actual cuando no había clave explícita", () => {
  const opts = parseReencryptCliOptions(["--new-key", KEY_B, "--dry-run"], {
    AZKIN_JWT_SECRET: "jwt-actual",
    AZKIN_TLS_ENCRYPTION_KEY: "",
  });

  assert.equal(opts.oldKeyHex, resolveTlsEncryptionKey(undefined, "jwt-actual").value);
  assert.equal(opts.newKeyHex, KEY_B);
  assert.equal(opts.dryRun, true);
});

test("soporta rotación de AZKIN_JWT_SECRET sin AZKIN_TLS_ENCRYPTION_KEY (variables AZKIN_OLD_*)", () => {
  const opts = parseReencryptCliOptions([], {
    AZKIN_OLD_JWT_SECRET: "jwt-1",
    AZKIN_JWT_SECRET: "jwt-2",
  });

  assert.equal(opts.oldKeyHex, resolveTlsEncryptionKey(undefined, "jwt-1").value);
  assert.equal(opts.newKeyHex, resolveTlsEncryptionKey(undefined, "jwt-2").value);
});

test("soporta rotación entre dos claves explícitas (--old-key y --new-key)", () => {
  const opts = parseReencryptCliOptions(["--old-key", KEY_A, "--new-key", KEY_B], {
  });

  assert.equal(opts.oldKeyHex, KEY_A);
  assert.equal(opts.newKeyHex, KEY_B);
});

test("la base sale de AZKIN_SQLITE_PATH, de --db-path, o de data/azkin.db por defecto", () => {
  const args = ["--old-key", KEY_A, "--new-key", KEY_B];
  assert.equal(parseReencryptCliOptions(args, {}).dbPath, "data/azkin.db");
  assert.equal(parseReencryptCliOptions(args, { AZKIN_SQLITE_PATH: "/app/data/azkin.db" }).dbPath, "/app/data/azkin.db");
  assert.equal(parseReencryptCliOptions([...args, "--db-path", "/tmp/otra.db"], { AZKIN_SQLITE_PATH: "/app/data/azkin.db" }).dbPath, "/tmp/otra.db");
});

test("falla si no se especifica ni origen anterior ni destino nuevo", () => {
  assert.throws(
    () =>
      parseReencryptCliOptions([], {
            AZKIN_JWT_SECRET: "jwt-1",
      }),
    /Debes indicar la clave\/JWT anterior/,
  );
});
