// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { env } from "./infrastructure/config/env";
import { buildContainer } from "./composition-root";
import { logger } from "./infrastructure/logger";
import { seedFirstAdmin } from "./infrastructure/config/seed-first-admin";
import { BcryptPasswordHasher } from "./infrastructure/security/bcrypt-password-hasher";
import { generateBase62InstanceId } from "./application/services/sponsor-unlock";
import { FieldCipher } from "./infrastructure/security/field-cipher";
import { openDatabase } from "./infrastructure/persistence/sqlite/open-database";
import { rewriteStoredSecrets, sealPlaintext } from "./infrastructure/persistence/sqlite/rewrite-stored-secrets";
import { SqliteInstanceIdentityRepository } from "./infrastructure/persistence/sqlite/repositories/sqlite-instance-identity.repository";
import { SqliteUserRepository } from "./infrastructure/persistence/sqlite/repositories/sqlite-user.repository";
import { SqliteMonitorRepository } from "./infrastructure/persistence/sqlite/repositories/sqlite-monitor.repository";

const SHUTDOWN_TIMEOUT_MS = 8_000;

async function bootstrap(): Promise<void> {
  const { db, appliedMigrations } = openDatabase({ path: env.sqlitePath, mongoUri: env.mongoUri });
  logger.info(`Base de datos SQLite: ${env.sqlitePath}`);
  if (appliedMigrations.length > 0) logger.info(`Migraciones de esquema aplicadas: ${appliedMigrations.join(", ")}`);

  // Asegurar que la identidad única persistente (64 chars) exista desde el primer arranque.
  await new SqliteInstanceIdentityRepository(db).getOrCreate(() => generateBase62InstanceId());

  // Cifra los secretos que sigan en claro (datos anteriores al cifrado en reposo). Idempotente.
  if (env.tlsEncryptionKey) {
    const sealed = rewriteStoredSecrets(db, sealPlaintext(new FieldCipher(env.tlsEncryptionKey)));
    if (sealed.changed > 0) logger.info(`Secretos guardados cifrados en reposo: ${sealed.changed}`);
  } else {
    logger.warn("Sin AZKIN_TLS_ENCRYPTION_KEY válida: los secretos de canales, monitores y respaldos quedan en claro en la base de datos");
  }

  // Ejecutar el seeder del primer admin antes de arrancar el contenedor de DI
  await seedFirstAdmin(new SqliteUserRepository(db), new SqliteMonitorRepository(db), new BcryptPasswordHasher(), env);

  const { server, scheduler, stopBackgroundWork } = buildContainer(env, db);
  await scheduler.start();

  server.listen(env.port, () => {
    logger.info(`Azkin backend listening on port ${env.port}`);
  });

  let shuttingDown = false;
  const shutdown = async (reason: string, exitCode = 0): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`Apagando (${reason})...`);
    // Si algo se cuelga (una conexión que no cierra, una tarea que no termina), se sale igual: Docker
    // espera 10 s antes de matar el proceso y es mejor terminar ordenado dentro de ese margen.
    const forceExit = setTimeout(() => {
      logger.error(`El apagado tardó más de ${SHUTDOWN_TIMEOUT_MS} ms; se fuerza la salida`);
      process.exit(exitCode || 1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceExit.unref();
    try {
      scheduler.stopAll();
      await stopBackgroundWork();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeIdleConnections();
      });
      // Al cerrar, SQLite vuelca el WAL al archivo principal (QA-048).
      db.close();
    } catch (err) {
      logger.error("Error durante el apagado", err);
      exitCode = exitCode || 1;
    }
    process.exit(exitCode);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  // Un fallo puntual no capturado (p. ej. un error en una tarea de fondo) se registra y el
  // proceso sigue; una excepción síncrona no capturada deja el proceso en un estado incierto, así
  // que se cierra ordenado y Docker lo reinicia (restart: unless-stopped).
  process.on("unhandledRejection", (reason) => {
    logger.error("Promesa rechazada sin manejar", reason);
  });
  process.on("uncaughtException", (err) => {
    logger.error("Excepción no capturada; reiniciando el proceso", err);
    void shutdown("uncaughtException", 1);
  });
}

bootstrap().catch((error) => {
  logger.error("Fatal error during bootstrap", error);
  process.exit(1);
});
