// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import fs from "fs";
import { MongoClient } from "mongodb";
import { ContractFixture, ContractKind, contractDataset, runContract } from "./contract";

/*
 * Graba los fixtures de contrato desde un backend 1.x real (S10-06). El dataset tiene que estar
 * en Mongo antes de que arranque el backend, así que son dos pasos:
 *
 *   tsx src/test-support/record-contract.ts seed <mongo-uri> <now-ms>
 *   (arrancar el backend 1.x contra ese Mongo, con AZKIN_TLS_ENCRYPTION_KEY = "a" × 64 y
 *    AZKIN_FIRST_CHECK_DELAY_MS alto para que no agregue heartbeats propios)
 *   tsx src/test-support/record-contract.ts record <api|federation> <url-base> <now-ms> <versión> <salida.json>
 *
 * Grabar `api` antes que `federation`: el contrato de federación termina revocando al par. Grabar
 * enseguida después de sembrar (el test fija su reloj en la hora del servidor al grabar, y los
 * heartbeats del dataset están a horas exactas de <now-ms>: hasta 1 h de margen).
 */
async function seed(uri: string, now: number): Promise<void> {
  const client = new MongoClient(uri);
  await client.connect();
  try {
    const db = client.db();
    await db.dropDatabase();
    for (const [collection, docs] of Object.entries(contractDataset(now))) {
      if (docs.length > 0) await db.collection(collection).insertMany(docs.map((d) => ({ ...d })));
    }
  } finally {
    await client.close();
  }
}

async function record(kind: ContractKind, baseUrl: string, now: number, version: string, out: string): Promise<void> {
  const run = await runContract(baseUrl.replace(/\/$/, ""), kind, now);
  const fixture: ContractFixture = {
    kind,
    recordedFrom: version,
    recordedAt: new Date().toISOString(),
    now,
    serverClock: run.serverClock,
    responses: run.responses,
  };
  fs.writeFileSync(out, JSON.stringify(fixture, null, 2) + "\n");
  for (const r of fixture.responses) console.info(`${r.status} ${r.method} ${r.path.slice(0, 70)} — ${r.name}`);
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  if (command === "seed" && args.length === 2) return seed(args[0], Number(args[1]));
  if (command === "record" && args.length === 5 && (args[0] === "api" || args[0] === "federation")) {
    return record(args[0], args[1], Number(args[2]), args[3], args[4]);
  }
  throw new Error("Uso: seed <mongo-uri> <now-ms> | record <api|federation> <url-base> <now-ms> <versión> <salida.json>");
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
