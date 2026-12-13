// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import dotenv from "dotenv";
dotenv.config({ quiet: true });
import path from "path";
import { ReencryptFederationSecretsUseCase } from "../application/use-cases/federation/reencrypt-federation-secrets.usecase";
import { openExistingDatabase } from "./open-existing-database";
import { SqliteFederatedInstanceRepository } from "../infrastructure/persistence/sqlite/repositories/sqlite-federated-instance.repository";
import { SqliteAuditLogRepository } from "../infrastructure/persistence/sqlite/repositories/sqlite-audit-log.repository";
import { decryptPrivateKey, encryptPrivateKey } from "../infrastructure/security/tls-key-cipher";
import { parseReencryptCliOptions, REENCRYPT_CLI_USAGE } from "./reencrypt-federation-cli";
import { reencryptWith, rewriteStoredSecrets } from "../infrastructure/persistence/sqlite/rewrite-stored-secrets";

async function main(): Promise<void> {
  const options = parseReencryptCliOptions(process.argv.slice(2), process.env);
  if (options.help) {
    console.log(REENCRYPT_CLI_USAGE);
    return;
  }

  if (options.oldKeyHex.toLowerCase() === options.newKeyHex.toLowerCase()) {
    console.error("Error: la clave de cifrado anterior y la nueva son idénticas. No se ejecutaron cambios.");
    process.exitCode = 1;
    return;
  }

  const db = openExistingDatabase(path.resolve(options.dbPath));
  try {
    const repo = new SqliteFederatedInstanceRepository(db);
    const auditRepo = new SqliteAuditLogRepository(db);
    const useCase = new ReencryptFederationSecretsUseCase(
      repo,
      decryptPrivateKey,
      encryptPrivateKey,
      auditRepo,
    );

    const result = await useCase.execute({
      oldKeyHex: options.oldKeyHex,
      newKeyHex: options.newKeyHex,
      dryRun: options.dryRun,
      actor: "cli:reencrypt-federation",
    });

    const prefix = result.dryRun ? "[DRY-RUN] " : "";
    console.log(
      `${prefix}Instancias revisadas: ${result.total} | Re-cifradas: ${result.reencrypted} | Ya usaban la clave nueva: ${result.alreadyUsingNewKey} | Fallidas: ${result.failed.length}`,
    );

    for (const item of result.failed) {
      console.error(`  - ${item.label} (${item.id}): ${item.reason}`);
    }

    const stored = rewriteStoredSecrets(db, reencryptWith(options.oldKeyHex, options.newKeyHex), options.dryRun);
    console.log(`${prefix}Otros secretos (canales, monitores, respaldos) re-cifrados: ${stored.changed} | Fallidos: ${stored.failed}`);

    if (result.failed.length > 0 || stored.failed > 0) {
      process.exitCode = 1;
    }
  } finally {
    db.close();
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`Error: ${message}`);
  console.error("\nUsa --help para ver las opciones disponibles.");
  process.exit(1);
});
