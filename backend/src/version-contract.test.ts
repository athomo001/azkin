// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import { AddressInfo } from "net";
import path from "path";
import { isDeepStrictEqual } from "util";
import { buildContainer } from "./composition-root";
import { Env } from "./infrastructure/config/env";
import { openDatabase } from "./infrastructure/persistence/sqlite/open-database";
import { migrateMongoToSqlite } from "./scripts/migrate-mongo/migrate";
import { ContractFixture, contractDataset, runContract } from "./test-support/contract";
import { MemoryMongoSource } from "./test-support/memory-mongo-source";
import { KEY, migrationOptions, tempDir } from "./test-support/migration-dataset";

/*
 * Spec 10 §4 y §7.1 (S10-37): 2.0 tiene que responder lo mismo que 1.6.0. Los fixtures se grabaron
 * contra un backend 1.6.0 real sembrado con `contractDataset(now)` (test-support/record-contract.ts):
 *   - federación: lo que ve un par 1.x al sincronizar con una instancia ya migrada;
 *   - API de lectura: lo que ve el frontend (monitores, estadísticas, informes).
 * Aquí ese mismo dataset pasa por la migración y se levanta la app completa de 2.0
 * (`buildContainer`, el mismo cableado de producción), con el reloj fijado en la hora que tenía
 * 1.6.0 al responder.
 */
const FIXTURES = path.join(__dirname, "test-support/fixtures");

function testEnv(sqlitePath: string): Env {
  return {
    port: 0,
    jwtSecret: "contrato-de-federacion-clave-de-pruebas-0123456789",
    jwtExpiresInSeconds: 7200,
    checkConcurrency: 5,
    firstCheckDelayMs: 3_600_000,
    degradedLatencyMs: 5000,
    acceleratedIntervalSeconds: 15,
    flapThreshold: 4,
    flapWindowSeconds: 300,
    corsOrigin: "*",
    bcryptCost: 4,
    tlsEncryptionKey: KEY,
    smtp: { port: 587, secure: false },
    themeModesPath: path.join(sqlitePath, "..", "huevo"),
    reportsDefaultTimeZone: "UTC",
    nvdApiKey: null,
    auditRetentionDays: 180,
    sqlitePath,
    dbBackupKeep: 0,
    egress: { blockInternal: false, blockPrivate: false, blockedCidrs: [] },
  };
}

const files = fs.readdirSync(FIXTURES).filter((f) => f.endsWith(".json")).sort();

test("hay fixtures de contrato de federación y de API", () => {
  const kinds = files.map((f) => (JSON.parse(fs.readFileSync(path.join(FIXTURES, f), "utf8")) as ContractFixture).kind);
  assert.ok(kinds.includes("federation") && kinds.includes("api"), files.join(", "));
});

for (const file of files) {
  const fixture = JSON.parse(fs.readFileSync(path.join(FIXTURES, file), "utf8")) as ContractFixture;

  test(`contrato ${fixture.kind}: 2.0 responde igual que ${fixture.recordedFrom}`, async () => {
    const { target, cleanup } = tempDir();
    mock.timers.enable({ apis: ["Date"], now: fixture.serverClock });
    let stop: (() => Promise<void>) | null = null;
    let close: (() => void) | null = null;
    try {
      const outcome = await migrateMongoToSqlite(new MemoryMongoSource(contractDataset(fixture.now)), migrationOptions(target, { now: fixture.now }));
      assert.equal(outcome.status, "migrated", outcome.report?.error ?? outcome.message);

      const { db } = openDatabase({ path: target });
      close = () => db.close();
      const { server, stopBackgroundWork } = buildContainer(testEnv(target), db);
      stop = async () => {
        await stopBackgroundWork();
        await new Promise((resolve) => server.close(resolve));
      };
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const { port } = server.address() as AddressInfo;

      const { responses } = await runContract(`http://127.0.0.1:${port}`, fixture.kind, fixture.now);
      assert.deepEqual(responses.map((r) => r.name), fixture.responses.map((r) => r.name), "el fixture no corresponde a la lista de pedidos actual: volver a grabarlo");
      const differing = fixture.responses.filter((expected, i) => !isDeepStrictEqual(responses[i], expected));
      for (const expected of differing) {
        const i = fixture.responses.indexOf(expected);
        assert.deepEqual(responses[i], expected, `«${expected.name}» (${expected.method} ${expected.path}); difieren en total: ${differing.map((d) => d.name).join(" · ")}`);
      }
    } finally {
      await stop?.();
      close?.();
      mock.timers.reset();
      cleanup();
    }
  });
}
