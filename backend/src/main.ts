// Azkin — Autor: Athan Espinoza (GitHub: athomo001)
import { env } from "./infrastructure/config/env";
import { buildContainer } from "./composition-root";
import { connectMongo, disconnectMongo } from "./infrastructure/persistence/mongoose/connection";
import { logger } from "./infrastructure/logger";
import { seedFirstAdmin } from "./infrastructure/config/seed-first-admin";
import { MongooseUserRepository } from "./infrastructure/persistence/mongoose/repositories/mongoose-user.repository";
import { BcryptPasswordHasher } from "./infrastructure/security/bcrypt-password-hasher";
import { MongooseInstanceIdentityRepository } from "./infrastructure/persistence/mongoose/repositories/mongoose-instance-identity.repository";
import { generateBase62InstanceId } from "./application/services/sponsor-unlock";
import { rewriteStoredSecrets, sealPlaintext } from "./infrastructure/persistence/mongoose/rewrite-stored-secrets";
import { FieldCipher } from "./infrastructure/security/field-cipher";

async function bootstrap(): Promise<void> {
  await connectMongo(env.mongoUri);
  logger.info("Connected to MongoDB");

  // Asegurar que la identidad única persistente (64 chars) exista desde el primer arranque.
  await new MongooseInstanceIdentityRepository().getOrCreate(() => generateBase62InstanceId());

  // Cifra los secretos que sigan en claro (datos anteriores al cifrado en reposo). Idempotente.
  if (env.tlsEncryptionKey) {
    const sealed = await rewriteStoredSecrets(sealPlaintext(new FieldCipher(env.tlsEncryptionKey)));
    if (sealed.changed > 0) logger.info(`Secretos guardados cifrados en reposo: ${sealed.changed}`);
  } else {
    logger.warn("Sin AZKIN_TLS_ENCRYPTION_KEY válida: los secretos de canales, monitores y respaldos quedan en claro en la base de datos");
  }

  // Ejecutar el seeder del primer admin antes de arrancar el contenedor de DI
  await seedFirstAdmin(new MongooseUserRepository(), new BcryptPasswordHasher(), env);

  const { server, scheduler } = buildContainer(env);
  await scheduler.start();

  server.listen(env.port, () => {
    logger.info(`Azkin backend listening on port ${env.port}`);
  });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info(`Received ${signal}, shutting down gracefully...`);
    scheduler.stopAll();
    server.close();
    await disconnectMongo();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

bootstrap().catch((error) => {
  logger.error("Fatal error during bootstrap", error);
  process.exit(1);
});
