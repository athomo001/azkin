// Azkin — Autor: Athan Espinoza (GitHub: athomo001)
import "dotenv/config";
import mongoose from "mongoose";
import { UnlockSponsorButtonUseCase } from "../application/use-cases/system/unlock-sponsor-button.usecase";
import { generateBase62InstanceId } from "../application/services/sponsor-unlock";
import { MongooseAuditLogRepository } from "../infrastructure/persistence/mongoose/repositories/mongoose-audit-log.repository";
import { MongooseInstanceIdentityRepository } from "../infrastructure/persistence/mongoose/repositories/mongoose-instance-identity.repository";
import { parseUnlockSponsorCliOptions, UNLOCK_SPONSOR_CLI_USAGE } from "./unlock-sponsor-cli";

async function main(): Promise<void> {
  const options = parseUnlockSponsorCliOptions(process.argv.slice(2), process.env);
  if (options.help) {
    console.log(UNLOCK_SPONSOR_CLI_USAGE);
    return;
  }

  await mongoose.connect(options.mongoUri);
  try {
    const identityRepo = new MongooseInstanceIdentityRepository();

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

    const auditRepo = new MongooseAuditLogRepository();
    const useCase = new UnlockSponsorButtonUseCase(identityRepo, auditRepo);
    const result = await useCase.execute(options.token!);

    if (result.alreadyUnlocked) {
      console.log(`Ya estaba desbloqueado (desde ${result.unlockedAt.toISOString()}).`);
    } else {
      console.log(`Botón de patrocinio desbloqueado para la instancia ${result.instanceId.slice(0, 8)}...`);
    }
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`Error: ${message}`);
  process.exit(1);
});
