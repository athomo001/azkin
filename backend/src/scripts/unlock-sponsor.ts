// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import dotenv from "dotenv";
dotenv.config({ quiet: true });
import path from "path";
import { PropagateSponsorUnlockUseCase } from "../application/use-cases/system/propagate-sponsor-unlock.usecase";
import { UnlockSponsorButtonUseCase } from "../application/use-cases/system/unlock-sponsor-button.usecase";
import { generateBase62InstanceId } from "../application/services/sponsor-unlock";
import { resolveTlsEncryptionKey } from "../infrastructure/config/resolve-tls-encryption-key";
import { SqliteAuditLogRepository } from "../infrastructure/persistence/sqlite/repositories/sqlite-audit-log.repository";
import { SqliteFederatedInstanceRepository } from "../infrastructure/persistence/sqlite/repositories/sqlite-federated-instance.repository";
import { SqliteInstanceIdentityRepository } from "../infrastructure/persistence/sqlite/repositories/sqlite-instance-identity.repository";
import { openExistingDatabase } from "./open-existing-database";
import { FederationFetchClient } from "../infrastructure/security/federation-fetch-client";
import { decryptPrivateKey } from "../infrastructure/security/tls-key-cipher";
import { parseUnlockSponsorCliOptions, UNLOCK_SPONSOR_CLI_USAGE } from "./unlock-sponsor-cli";

async function main(): Promise<void> {
  const options = parseUnlockSponsorCliOptions(process.argv.slice(2), process.env);
  if (options.help) {
    console.log(UNLOCK_SPONSOR_CLI_USAGE);
    return;
  }

  const db = openExistingDatabase(path.resolve(options.dbPath));
  try {
    const identityRepo = new SqliteInstanceIdentityRepository(db);

    if (options.status) {
      const current = await identityRepo.getOrCreate(() => generateBase62InstanceId());
      console.log(`Instance ID: ${current.instanceId}`);
      console.log(`Sponsor unlocked: ${current.sponsorButtonUnlocked ? "yes" : "no"}`);
      if (current.sponsorUnlockedAt) {
        console.log(`Unlocked at: ${current.sponsorUnlockedAt.toISOString()}`);
      }
      if (current.unlockFailedAttempts > 0 || current.unlockLockedUntil) {
        console.log(`Failed unlock attempts: ${current.unlockFailedAttempts}`);
      }
      if (current.unlockLockedUntil && current.unlockLockedUntil.getTime() > Date.now()) {
        console.log(`Cooldown active until: ${current.unlockLockedUntil.toISOString()}`);
      }
      return;
    }

    const auditRepo = new SqliteAuditLogRepository(db);
    const useCase = new UnlockSponsorButtonUseCase(identityRepo, auditRepo);
    const result = await useCase.execute(options.token!);

    if (result.alreadyUnlocked) {
      console.log(`Ya estaba desbloqueado (desde ${result.unlockedAt.toISOString()}).`);
    } else {
      console.log(`Botón de patrocinio desbloqueado para la instancia ${result.instanceId.slice(0, 8)}...`);
    }

    // Propagar el desbloqueo criptográfico a todos los nodos federados activos en la malla.
    const jwtSecret = process.env.AZKIN_JWT_SECRET ?? "";
    const resolvedKey = jwtSecret || process.env.AZKIN_TLS_ENCRYPTION_KEY
      ? resolveTlsEncryptionKey(process.env.AZKIN_TLS_ENCRYPTION_KEY, jwtSecret).value
      : undefined;
    if (resolvedKey) {
      const propagate = new PropagateSponsorUnlockUseCase(
        identityRepo,
        new SqliteFederatedInstanceRepository(db),
        new FederationFetchClient(),
        decryptPrivateKey,
        resolvedKey,
        auditRepo,
      );
      const meshResult = await propagate.broadcastToPeers();
      if (meshResult.total > 0) {
        console.log(`Nodos federados sincronizados en malla: ${meshResult.notified}/${meshResult.total}.`);
      }
    }
  } finally {
    db.close();
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`Error: ${message}`);
  process.exit(1);
});
