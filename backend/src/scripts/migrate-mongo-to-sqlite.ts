// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import dotenv from "dotenv";
dotenv.config({ quiet: true });
import fs from "fs";
import path from "path";
import { resolveTlsEncryptionKey } from "../infrastructure/config/resolve-tls-encryption-key";
import { migrateMongoToSqlite } from "./migrate-mongo/migrate";
import { MongoDriverSource } from "./migrate-mongo/mongo-source";
import { MIGRATE_CLI_USAGE, parseMigrateCliOptions } from "./migrate-mongo-to-sqlite-cli";

/**
 * Migración de 1.x (MongoDB) a 2.0 (SQLite), spec 10 §5. Códigos de salida: 0 migrada o ya
 * migrada (o prueba en seco correcta), 1 fallo (Mongo intacto, sin base SQLite), 2 uso incorrecto.
 */
async function main(): Promise<number> {
  let options;
  try {
    options = parseMigrateCliOptions(process.argv.slice(2), process.env);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    console.error(MIGRATE_CLI_USAGE);
    return 2;
  }
  if (options.help) {
    console.log(MIGRATE_CLI_USAGE);
    return 0;
  }

  const jwtSecret = process.env.AZKIN_JWT_SECRET ?? "";
  const rawKey = process.env.AZKIN_TLS_ENCRYPTION_KEY;
  const encryptionKey = rawKey || jwtSecret ? (resolveTlsEncryptionKey(rawKey, jwtSecret).value ?? null) : null;

  const targetPath = path.resolve(options.dbPath);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const reportPath = path.resolve(options.reportPath);

  console.log(`Origen: MongoDB · destino: ${targetPath}${options.dryRun ? " (prueba en seco)" : ""}`);
  const source = await MongoDriverSource.connect(options.mongoUri);
  try {
    const outcome = await migrateMongoToSqlite(source, {
      targetPath,
      dryRun: options.dryRun,
      batchSize: options.batchSize,
      reportPath,
      encryptionKey,
      log: (message) => console.log(`  ${message}`),
    });
    for (const check of outcome.report?.checks ?? []) {
      console.log(`  ${check.ok ? "✓" : "✗"} ${check.name}${check.note ? ` — ${check.note}` : ""}`);
      for (const failure of check.failures ?? []) console.log(`      ${failure}`);
    }
    (outcome.status === "failed" ? console.error : console.log)(outcome.message);
    return outcome.status === "failed" ? 1 : 0;
  } finally {
    await source.close();
  }
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(`La migración falló: ${(err instanceof Error ? err.message : String(err)).replace(/\.+$/, "")}. Mongo no se modificó.`);
    process.exit(1);
  },
);
