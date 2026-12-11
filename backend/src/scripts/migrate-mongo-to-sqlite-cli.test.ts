// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "path";
import { DEFAULT_BATCH_SIZE, parseMigrateCliOptions } from "./migrate-mongo-to-sqlite-cli";

const URI = "mongodb://localhost:27017/azkin";

test("migrate cli: toma el origen y el destino del entorno", () => {
  const options = parseMigrateCliOptions([], { AZKIN_MONGO_URI: URI, AZKIN_SQLITE_PATH: "/data/azkin.db" });
  assert.deepEqual(options, {
    mongoUri: URI,
    dbPath: "/data/azkin.db",
    dryRun: false,
    batchSize: DEFAULT_BATCH_SIZE,
    reportPath: path.join("/data", "migration-report.json"),
    help: false,
  });
});

test("migrate cli: los flags ganan sobre el entorno", () => {
  const options = parseMigrateCliOptions(
    ["--mongo-uri", "mongodb://otro/azkin", "--db-path", "x/a.db", "--dry-run", "--batch-size", "500", "--report", "r.json"],
    { AZKIN_MONGO_URI: URI },
  );
  assert.equal(options.mongoUri, "mongodb://otro/azkin");
  assert.equal(options.dbPath, "x/a.db");
  assert.equal(options.dryRun, true);
  assert.equal(options.batchSize, 500);
  assert.equal(options.reportPath, "r.json");
});

test("migrate cli: por defecto data/azkin.db", () => {
  const options = parseMigrateCliOptions([], { AZKIN_MONGO_URI: URI });
  assert.equal(options.dbPath, "data/azkin.db");
  assert.equal(options.reportPath, path.join("data", "migration-report.json"));
});

test("migrate cli: errores de uso", () => {
  assert.throws(() => parseMigrateCliOptions([], {}), /Falta el origen/);
  assert.throws(() => parseMigrateCliOptions(["--batch-size", "0"], { AZKIN_MONGO_URI: URI }), /entero positivo/);
  assert.throws(() => parseMigrateCliOptions(["--db-path"], { AZKIN_MONGO_URI: URI }), /Falta el valor/);
  assert.throws(() => parseMigrateCliOptions(["--force"], { AZKIN_MONGO_URI: URI }), /Opción desconocida/);
});

test("migrate cli: --help no exige origen", () => {
  assert.equal(parseMigrateCliOptions(["--help"], {}).help, true);
});
