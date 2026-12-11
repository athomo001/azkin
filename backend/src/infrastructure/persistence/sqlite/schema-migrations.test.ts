// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { SqliteDb } from "./sqlite-db";
import { applySchemaMigrations, loadSchemaMigrations, type SchemaMigration } from "./schema-migrations";

function migrationsDir(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "azkin-migrations-"));
  for (const [name, sql] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), sql);
  return dir;
}

test("las migraciones del proyecto empiezan en 001 y son consecutivas", () => {
  const migrations = loadSchemaMigrations();
  assert.ok(migrations.length >= 1);
  assert.deepEqual(
    migrations.map((m) => m.version),
    migrations.map((_, i) => i + 1),
  );
  assert.equal(migrations[0].name, "initial");
});

test("ignora archivos que no son migraciones y ordena por versión", () => {
  const dir = migrationsDir({
    "002-segunda.sql": "CREATE TABLE b (x INTEGER) STRICT;",
    "001-primera.sql": "CREATE TABLE a (x INTEGER) STRICT;",
    "README.md": "no es una migración",
    "3-mal-nombre.sql": "SELECT 1;",
  });
  try {
    assert.deepEqual(
      loadSchemaMigrations(dir).map((m) => `${m.version}-${m.name}`),
      ["1-primera", "2-segunda"],
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("un hueco en la numeración es un error", () => {
  const dir = migrationsDir({ "001-a.sql": "SELECT 1;", "003-c.sql": "SELECT 1;" });
  try {
    assert.throws(() => loadSchemaMigrations(dir), /se esperaba la versión 2/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("aplica solo las pendientes y es idempotente", () => {
  const db = SqliteDb.open(":memory:");
  try {
    const all = loadSchemaMigrations();
    assert.deepEqual(applySchemaMigrations(db, all), all.map((m) => m.version));
    assert.deepEqual(applySchemaMigrations(db, all), []);
    assert.equal(db.get<{ n: number }>("SELECT count(*) AS n FROM schema_migrations")?.n, all.length);

    const extra: SchemaMigration = { version: all.length + 1, name: "extra", sql: "CREATE TABLE extra (x INTEGER) STRICT;" };
    assert.deepEqual(applySchemaMigrations(db, [...all, extra]), [extra.version]);
  } finally {
    db.close();
  }
});

test("una migración que falla no deja nada a medias", () => {
  const db = SqliteDb.open(":memory:");
  try {
    const broken: SchemaMigration = {
      version: 1,
      name: "rota",
      sql: "CREATE TABLE parcial (x INTEGER) STRICT; CREATE TABLE parcial (x INTEGER) STRICT;",
    };
    assert.throws(() => applySchemaMigrations(db, [broken]));
    assert.equal(db.get("SELECT name FROM sqlite_schema WHERE name = 'parcial'"), undefined);
    assert.equal(db.get<{ n: number }>("SELECT count(*) AS n FROM schema_migrations")?.n, 0);
  } finally {
    db.close();
  }
});

test("no arranca sobre una base con migraciones que este código no conoce", () => {
  const db = SqliteDb.open(":memory:");
  try {
    const all = loadSchemaMigrations();
    applySchemaMigrations(db, all);
    db.run("INSERT INTO schema_migrations (version, name, applied_at) VALUES (999, 'futura', 0)");
    assert.throws(() => applySchemaMigrations(db, all), /no conoce \(999\)/);
  } finally {
    db.close();
  }
});
