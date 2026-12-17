// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { MigrationRequiredError, openDatabase } from "./open-database";
import { SqliteDb } from "./sqlite-db";
import { applySchemaMigrations } from "./schema-migrations";

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "azkin-open-db-"));
}

test("abrir: crea la base y aplica el esquema; la segunda vez no aplica nada", () => {
  const dir = tempDir();
  const file = path.join(dir, "sub", "azkin.db");
  try {
    const first = openDatabase({ path: file });
    assert.deepEqual(first.appliedMigrations, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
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

test("S11-21: aplica 002-vulnerabilities.sql sobre una base 2.0 con datos existentes sin alterarlos", () => {
  const dir = tempDir();
  const file = path.join(dir, "azkin.db");
  const initialSqlPath = path.join(__dirname, "migrations", "001-initial.sql");
  const initialSql = fs.readFileSync(initialSqlPath, "utf8");
  let dbV20: SqliteDb | null = null;
  let upgradedDb: SqliteDb | null = null;
  try {
    // Simula una base 2.0 existente (solo migración 001 aplicada) con usuarios y monitores previos.
    dbV20 = SqliteDb.open(file);
    applySchemaMigrations(dbV20, [{ version: 1, name: "initial", sql: initialSql }]);
    dbV20.run(
      `INSERT INTO users (id, email, username, password_hash, role, created_at, updated_at)
       VALUES ('000000000000000000000010', 'admin@test.local', 'admin', 'hash', 'admin', 1000, 1000)`,
    );
    dbV20.run(
      `INSERT INTO monitors (id, user_id, name, type, target, created_at, updated_at)
       VALUES ('000000000000000000000020', '000000000000000000000010', 'Web', 'http', 'https://example.test', 1000, 1000)`,
    );
    dbV20.close();
    dbV20 = null;

    const upgraded = openDatabase({ path: file });
    upgradedDb = upgraded.db;
    assert.deepEqual(upgraded.appliedMigrations, [2, 3, 4, 5, 6, 7, 8, 9]);

    const userCount = upgraded.db.get<{ c: number }>("SELECT COUNT(*) AS c FROM users")?.c;
    const monitorCount = upgraded.db.get<{ c: number }>("SELECT COUNT(*) AS c FROM monitors")?.c;
    assert.equal(userCount, 1);
    assert.equal(monitorCount, 1);

    // Las 5 tablas nuevas de spec 11 quedan operativas y el singleton ...07 respeta el CHECK.
    const tables = upgraded.db
      .all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
      .map((r) => r.name);
    for (const expected of [
      "monitor_components",
      "monitor_fingerprints",
      "cve_findings",
      "vulnerability_settings",
      "cpe_lookup_cache",
    ]) {
      assert.ok(tables.includes(expected), `Falta tabla ${expected}`);
    }
    assert.throws(() =>
      upgraded.db.run("INSERT INTO vulnerability_settings (id, updated_at) VALUES ('000000000000000000000099', 2000)"),
    );
    upgraded.db.run("INSERT INTO vulnerability_settings (id, updated_at) VALUES ('000000000000000000000007', 2000)");
    const settingsRow = upgraded.db.get<{ id: string }>("SELECT id FROM vulnerability_settings");
    assert.equal(settingsRow?.id, "000000000000000000000007");
    upgraded.db.close();
    upgradedDb = null;
  } finally {
    dbV20?.close();
    upgradedDb?.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});
