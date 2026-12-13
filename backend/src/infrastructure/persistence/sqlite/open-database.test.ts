// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { MigrationRequiredError, openDatabase } from "./open-database";

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "azkin-open-db-"));
}

test("abrir: crea la base y aplica el esquema; la segunda vez no aplica nada", () => {
  const dir = tempDir();
  const file = path.join(dir, "sub", "azkin.db");
  try {
    const first = openDatabase({ path: file });
    assert.deepEqual(first.appliedMigrations, [1, 2]);
    first.db.close();
    const second = openDatabase({ path: file, mongoUri: "mongodb://azkin-db:27017/azkin" });
    assert.deepEqual(second.appliedMigrations, []);
    second.db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("guardia de arranque: sin base y con AZKIN_MONGO_URI definida no arranca ni crea el archivo", () => {
  const dir = tempDir();
  const file = path.join(dir, "azkin.db");
  try {
    assert.throws(() => openDatabase({ path: file, mongoUri: "mongodb://azkin-db:27017/azkin" }), (err: unknown) => {
      assert.ok(err instanceof MigrationRequiredError);
      assert.match(err.message, /migración/);
      return true;
    });
    assert.equal(fs.existsSync(file), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
