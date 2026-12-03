// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import { parseReencryptCliOptions } from "./reencrypt-federation-cli";
import { resolveTlsEncryptionKey } from "../infrastructure/config/resolve-tls-encryption-key";

const KEY_A = crypto.randomBytes(32).toString("hex");
const KEY_B = crypto.randomBytes(32).toString("hex");

test("QA-027 CLI: post-reinicio — usa --old-jwt-secret y toma la nueva AZKIN_TLS_ENCRYPTION_KEY del entorno", () => {
  const opts = parseReencryptCliOptions(["--old-jwt-secret", "jwt-viejo"], {
    AZKIN_MONGO_URI: "mongodb://azkin-db:27017/azkin",
    AZKIN_JWT_SECRET: "jwt-nuevo",
    AZKIN_TLS_ENCRYPTION_KEY: KEY_B,
  });

  assert.equal(opts.oldKeyHex, resolveTlsEncryptionKey(undefined, "jwt-viejo").value);
  assert.equal(opts.newKeyHex, KEY_B);
  assert.equal(opts.dryRun, false);
});

test("QA-027 CLI: pre-reinicio — usa --new-key y deriva la clave anterior del entorno actual cuando no había clave explícita", () => {
  const opts = parseReencryptCliOptions(["--new-key", KEY_B, "--dry-run"], {
    AZKIN_MONGO_URI: "mongodb://azkin-db:27017/azkin",
    AZKIN_JWT_SECRET: "jwt-actual",
    AZKIN_TLS_ENCRYPTION_KEY: "",
  });

  assert.equal(opts.oldKeyHex, resolveTlsEncryptionKey(undefined, "jwt-actual").value);
  assert.equal(opts.newKeyHex, KEY_B);
  assert.equal(opts.dryRun, true);
});

test("QA-027 CLI: soporta rotación de AZKIN_JWT_SECRET sin AZKIN_TLS_ENCRYPTION_KEY (variables AZKIN_OLD_*)", () => {
  const opts = parseReencryptCliOptions([], {
    AZKIN_MONGO_URI: "mongodb://azkin-db:27017/azkin",
    AZKIN_OLD_JWT_SECRET: "jwt-1",
    AZKIN_JWT_SECRET: "jwt-2",
  });

  assert.equal(opts.oldKeyHex, resolveTlsEncryptionKey(undefined, "jwt-1").value);
  assert.equal(opts.newKeyHex, resolveTlsEncryptionKey(undefined, "jwt-2").value);
});

test("QA-027 CLI: soporta rotación entre dos claves explícitas (--old-key y --new-key)", () => {
  const opts = parseReencryptCliOptions(["--old-key", KEY_A, "--new-key", KEY_B], {
    AZKIN_MONGO_URI: "mongodb://azkin-db:27017/azkin",
  });

  assert.equal(opts.oldKeyHex, KEY_A);
  assert.equal(opts.newKeyHex, KEY_B);
});

test("QA-027 CLI: falla si no se especifica ni origen anterior ni destino nuevo", () => {
  assert.throws(
    () =>
      parseReencryptCliOptions([], {
        AZKIN_MONGO_URI: "mongodb://azkin-db:27017/azkin",
        AZKIN_JWT_SECRET: "jwt-1",
      }),
    /Debes indicar la clave\/JWT anterior/,
  );
});
