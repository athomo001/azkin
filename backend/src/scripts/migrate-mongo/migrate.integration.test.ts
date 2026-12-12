// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import { randomBytes } from "crypto";
import { MongoClient } from "mongodb";
import { assertCompleteMigration, dataset, migrationOptions, tempDir } from "../../test-support/migration-dataset";
import { migrateMongoToSqlite } from "./migrate";
import { MongoDriverSource } from "./mongo-source";

/*
 * Spec 10 §8 (S10-35): Mongo sembrado → migración con el driver real → repositorios SQLite. Cubre
 * lo que la fuente en memoria no puede: filtros y orden interpretados por Mongo, tipos BSON tal
 * como los entrega el driver y lectura por cursores en tandas.
 *
 * Necesita AZKIN_TEST_MONGO_URI (en CI, el job "Migración desde Mongo"). Cada corrida siembra una
 * base propia y la borra al final.
 */
const BASE_URI = process.env.AZKIN_TEST_MONGO_URI;
const skip = BASE_URI ? false : "sin AZKIN_TEST_MONGO_URI";

/** Misma URI con otra base: así los tests no se pisan entre sí ni con otras corridas. */
function uriWithDatabase(uri: string, database: string): string {
  const url = new URL(uri);
  url.pathname = `/${database}`;
  return url.toString();
}

async function withSeededMongo(run: (uri: string) => Promise<void>): Promise<void> {
  const uri = uriWithDatabase(BASE_URI!, `azkin-migrate-${randomBytes(4).toString("hex")}`);
  const client = new MongoClient(uri);
  await client.connect();
  try {
    const db = client.db();
    for (const [collection, docs] of Object.entries(dataset())) {
      if (docs.length > 0) await db.collection(collection).insertMany(docs.map((d) => ({ ...d })));
    }
    // Índice como el de 1.x: la migración recorre los heartbeats ordenados por fecha.
    await db.collection("heartbeats").createIndex({ monitorId: 1, timestamp: 1 });
    await run(uri);
  } finally {
    await client.db().dropDatabase();
    await client.close();
  }
}

test("Mongo real: migración completa con el driver, verificación y repositorios SQLite", { skip }, async () => {
  await withSeededMongo(async (uri) => {
    const { dir, target, cleanup } = tempDir();
    const source = await MongoDriverSource.connect(uri);
    try {
      const outcome = await migrateMongoToSqlite(source, migrationOptions(target));
      await assertCompleteMigration(outcome, dir);

      const again = await migrateMongoToSqlite(source, migrationOptions(target));
      assert.equal(again.status, "already-migrated");
    } finally {
      await source.close();
      cleanup();
    }
  });
});

test("Mongo real: prueba en seco no deja base y no escribe en Mongo", { skip }, async () => {
  await withSeededMongo(async (uri) => {
    const { dir, target, cleanup } = tempDir();
    const source = await MongoDriverSource.connect(uri);
    const client = new MongoClient(uri);
    await client.connect();
    try {
      const countsBefore = await collectionCounts(client);
      const outcome = await migrateMongoToSqlite(source, migrationOptions(target, { dryRun: true }));
      assert.equal(outcome.status, "dry-run-ok", outcome.report?.error ?? outcome.message);
      assert.ok(outcome.report!.checks.every((c) => c.ok));
      assert.deepEqual(fs.readdirSync(dir), ["migration-report.json"]);
      assert.deepEqual(await collectionCounts(client), countsBefore);
    } finally {
      await source.close();
      await client.close();
      cleanup();
    }
  });
});

async function collectionCounts(client: MongoClient): Promise<Record<string, number>> {
  const db = client.db();
  const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name).sort();
  const counts: Record<string, number> = {};
  for (const name of names) counts[name] = await db.collection(name).countDocuments();
  return counts;
}
