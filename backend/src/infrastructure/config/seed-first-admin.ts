// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IUserRepository } from "../../application/ports/repositories/user-repository";
import { IPasswordHasher } from "../../application/ports/services/security";
import { passwordPolicyError } from "../../application/services/password-policy";
import { Env } from "./env";
import { logger } from "../logger";

/**
 * Seeder del primer administrador.
 *
 * Al arrancar el backend, si AZKIN_FIRST_ADMIN_EMAIL está configurado en el .env
 * y no existe ningún usuario en la base de datos, crea el admin inicial de forma
 * automática sin necesidad de pasar por el endpoint público de registro.
 *
 * Si ya existen usuarios, el seeder omite la operación sin fallar (idempotente).
 * Si se crea un nuevo admin, adopta automáticamente todos los monitores huérfanos
 * (cuyos userId no pertenezcan a ningún usuario existente en la BD).
 */
export interface OrphanMonitorAdopter {
  /** Reasigna a `adminId` los monitores cuyo creador ya no existe; devuelve cuántos. */
  adoptOrphanMonitors(adminId: string): Promise<number>;
}

export async function seedFirstAdmin(
  users: IUserRepository,
  monitors: OrphanMonitorAdopter,
  hasher: IPasswordHasher,
  env: Pick<Env, "firstAdminEmail" | "firstAdminPassword" | "firstAdminName">,
): Promise<void> {
  // Si las variables del seeder no están definidas, no hay nada que hacer
  if (!env.firstAdminEmail || !env.firstAdminPassword) return;

  // Comprobar si ya existe algún administrador en el sistema
  const existing = await users.findByEmail(env.firstAdminEmail);
  if (existing) {
    logger.info("[Seeder] El administrador inicial ya existe, seeder omitido.");
    return;
  }

  // No se bloquea el arranque (es la cuenta para poder entrar), pero se avisa: la contraseña del
  // .env es la del administrador principal y debería cumplir la misma política que la UI exige.
  const policyError = passwordPolicyError(env.firstAdminPassword, "admin");
  if (policyError) {
    logger.warn(`[Seeder] AZKIN_FIRST_ADMIN_PASSWORD no cumple la política de administradores: ${policyError}. Cámbiala desde el perfil al entrar.`);
  }

  const passwordHash = await hasher.hash(env.firstAdminPassword);
  await users.create({
    email: env.firstAdminEmail,
    username: env.firstAdminName,
    passwordHash,
  });

  // Recuperar el admin recién creado para obtener su _id real
  const newAdmin = await users.findByEmail(env.firstAdminEmail);
  if (!newAdmin) return;

  // Adoptar monitores huérfanos: reasignar al nuevo admin todos los monitores cuyo userId no
  // corresponda a ningún usuario existente.
  const adopted = await monitors.adoptOrphanMonitors(newAdmin.id);
  if (adopted > 0) {
    logger.info(`[Seeder] ${adopted} monitor(es) huérfano(s) reasignados al admin ${env.firstAdminEmail}`);
  }

  logger.info(
    `[Seeder] Administrador inicial creado: ${env.firstAdminEmail}`,
  );
}
