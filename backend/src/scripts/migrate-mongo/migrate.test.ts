// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import { SqliteDb } from "../../infrastructure/persistence/sqlite/sqlite-db";
import { MemoryMongoSource } from "../../test-support/memory-mongo-source";
import { assertCompleteMigration, dataset, migrationOptions, oid, OTHER_KEY, PEER, tempDir } from "../../test-support/migration-dataset";
import { MongoDoc } from "./mongo-source";
import { migrateMongoToSqlite } from "./migrate";
import { TimestampShifter } from "./timestamp-shifter";

test("migración completa: copia, omite lo que corresponde, verifica y deja azkin.db", async () => {
  const { dir, target, cleanup } = tempDir();
  try {
    const source = new MemoryMongoSource(dataset());
    const outcome = await migrateMongoToSqlite(source, migrationOptions(target));
    await assertCompleteMigration(outcome, dir);

    // Segunda corrida: idempotente, no toca nada.
    const before = fs.statSync(target).mtimeMs;
    const again = await migrateMongoToSqlite(source, migrationOptions(target));
    assert.equal(again.status, "already-migrated");
    assert.equal(fs.statSync(target).mtimeMs, before);
  } finally {
    cleanup();
  }
});

test("prueba en seco: verifica y no deja ninguna base", async () => {
  const { dir, target, cleanup } = tempDir();
  try {
    const outcome = await migrateMongoToSqlite(new MemoryMongoSource(dataset()), migrationOptions(target, { dryRun: true }));
    assert.equal(outcome.status, "dry-run-ok");
    assert.equal(outcome.report?.dryRun, true);
    assert.deepEqual(fs.readdirSync(dir), ["migration-report.json"]);
  } finally {
    cleanup();
  }
});

test("con otra clave los secretos no se descifran: falla la verificación y no se crea la base", async () => {
  const { dir, target, cleanup } = tempDir();
  try {
    const outcome = await migrateMongoToSqlite(new MemoryMongoSource(dataset()), migrationOptions(target, { encryptionKey: OTHER_KEY }));
    assert.equal(outcome.status, "failed");
    const secrets = outcome.report!.checks.find((c) => c.name === "secretos")!;
    assert.equal(secrets.ok, false);
    assert.deepEqual(secrets.failures, [
      "3 secretos de canales, monitores o respaldos no se descifran",
      `federated_instances ${PEER.toHexString()}: el secreto del par no se descifra`,
    ]);
    assert.deepEqual(fs.readdirSync(dir), ["migration-report.json"]);
  } finally {
    cleanup();
  }
});

test("sin clave, el chequeo de secretos se omite con una nota", async () => {
  const { target, cleanup } = tempDir();
  try {
    const outcome = await migrateMongoToSqlite(new MemoryMongoSource(dataset()), migrationOptions(target, { encryptionKey: null, dryRun: true }));
    assert.equal(outcome.status, "dry-run-ok");
    assert.match(outcome.report!.checks.find((c) => c.name === "secretos")!.note!, /Omitido/);
  } finally {
    cleanup();
  }
});

test("un dato inválido en el origen aborta sin dejar archivos a medio hacer", async () => {
  const { dir, target, cleanup } = tempDir();
  try {
    const data = dataset();
    data.users.push({ _id: oid(90), username: "huerfano", role: "viewer" });
    const outcome = await migrateMongoToSqlite(new MemoryMongoSource(data), migrationOptions(target));
    assert.equal(outcome.status, "failed");
    assert.match(outcome.report!.error!, /viewer sin adminId/);
    assert.deepEqual(fs.readdirSync(dir), ["migration-report.json"]);
  } finally {
    cleanup();
  }
});

test("restos de un intento anterior se descartan", async () => {
  const { dir, target, cleanup } = tempDir();
  try {
    fs.writeFileSync(`${target}.migrating`, "basura");
    fs.writeFileSync(`${target}.migrating-wal`, "basura");
    const outcome = await migrateMongoToSqlite(new MemoryMongoSource(dataset()), migrationOptions(target));
    assert.equal(outcome.status, "migrated");
    assert.deepEqual(fs.readdirSync(dir).sort(), ["azkin.db", "migration-report.json"]);
  } finally {
    cleanup();
  }
});

test("una base existente que no salió de una migración no se pisa", async () => {
  const { target, cleanup } = tempDir();
  try {
    const db = SqliteDb.open(target);
    db.exec("CREATE TABLE marca (x INTEGER)");
    db.close();
    const outcome = await migrateMongoToSqlite(new MemoryMongoSource(dataset()), migrationOptions(target));
    assert.equal(outcome.status, "failed");
    assert.match(outcome.message, /no proviene de una migración terminada/);
    const check = SqliteDb.open(target);
    try {
      assert.ok(check.get("SELECT name FROM sqlite_master WHERE name = 'marca'"));
    } finally {
      check.close();
    }
  } finally {
    cleanup();
  }
});

test("origen vacío: base válida con cero filas", async () => {
  const { target, cleanup } = tempDir();
  try {
    const outcome = await migrateMongoToSqlite(new MemoryMongoSource({}), migrationOptions(target));
    assert.equal(outcome.status, "migrated");
    assert.ok(outcome.report!.checks.every((c) => c.ok));
  } finally {
    cleanup();
  }
});

test("TimestampShifter: corre 1 ms los repetidos y los que retroceden", () => {
  const shifter = new TimestampShifter();
  assert.deepEqual([10, 10, 10, 11, 20, 15].map((t) => shifter.next(t)), [10, 11, 12, 13, 20, 21]);
  assert.equal(shifter.shifted, 4);
});

/** Origen que cambia entre la copia y la verificación (o que informa mal sus conteos). */
class DriftingSource extends MemoryMongoSource {
  private reads = 0;

  override async count(collection: string, filter = {}): Promise<number> {
    const n = await super.count(collection, filter);
    return collection === "monitors" ? n + 1 : n;
  }

  override async *find(collection: string, filter: Record<string, unknown>, opts = {}): AsyncIterable<MongoDoc> {
    const second = collection === "heartbeats" && ++this.reads > 2;
    for await (const doc of super.find(collection, filter, opts)) yield second ? { ...doc, status: 0 } : doc;
  }
}

test("la verificación detecta conteos que no cierran y una disponibilidad distinta", async () => {
  const { dir, target, cleanup } = tempDir();
  try {
    const outcome = await migrateMongoToSqlite(new DriftingSource(dataset()), migrationOptions(target));
    assert.equal(outcome.status, "failed");
    const failedChecks = outcome.report!.checks.filter((c) => !c.ok).map((c) => c.name);
    assert.deepEqual(failedChecks, ["conteos", "disponibilidad 30 días"]);
    assert.deepEqual(fs.readdirSync(dir), ["migration-report.json"]);
  } finally {
    cleanup();
  }
});
