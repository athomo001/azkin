// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { IInstanceIdentityRepository } from "../../ports/repositories/instance-identity-repository";
import { generateBase62InstanceId, verifySponsorUnlockToken } from "../../services/sponsor-unlock";

export const UNLOCK_RETRY_COOLDOWN_MS = 60 * 1000;
export const UNLOCK_LOCKOUT_THRESHOLD = 4;
export const UNLOCK_LONG_LOCKOUT_MS = 2 * 24 * 60 * 60 * 1000;

export interface UnlockSponsorButtonOutput {
  instanceId: string;
  alreadyUnlocked: boolean;
  unlockedAt: Date;
}

export function formatRemainingDuration(remainingMs: number): string {
  const totalSeconds = Math.max(1, Math.ceil(remainingMs / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

/**
 * Desbloquea el botón de patrocinio para esta instancia única verificando la firma Ed25519
 * emitida por el autor (`athomo001`) sobre `azkin:<instanceId>`.
 *
 * Aplica rate limit persistente en la base de datos:
 * - Fallos 1..3: espera obligatoria de 1 minuto antes del siguiente intento.
 * - Al llegar al 4.º fallo consecutivo (o más): bloqueo de 2 días (48 horas).
 */
export class UnlockSponsorButtonUseCase {
  constructor(
    private readonly instanceIdentity: IInstanceIdentityRepository,
    private readonly auditLog: IAuditLogRepository,
    private readonly publicKeyPem?: string,
    private readonly nowProvider: () => Date = () => new Date(),
  ) {}

  async execute(rawToken: string, actor = "cli:unlock-sponsor"): Promise<UnlockSponsorButtonOutput> {
    const now = this.nowProvider();
    const current = await this.instanceIdentity.getOrCreate(() => generateBase62InstanceId());

    if (current.sponsorButtonUnlocked && current.sponsorUnlockedAt) {
      return {
        instanceId: current.instanceId,
        alreadyUnlocked: true,
        unlockedAt: current.sponsorUnlockedAt,
      };
    }

    if (current.unlockLockedUntil && current.unlockLockedUntil.getTime() > now.getTime()) {
      const remainingMs = current.unlockLockedUntil.getTime() - now.getTime();
      throw new Error(
        `Demasiados intentos fallidos (${current.unlockFailedAttempts}). ` +
          `Espera ${formatRemainingDuration(remainingMs)} (hasta ${current.unlockLockedUntil.toISOString()}) antes de volver a intentar.`,
      );
    }

    const verification = verifySponsorUnlockToken(current.instanceId, rawToken, this.publicKeyPem);
    if (!verification.valid) {
      const nextFailedAttempts = (current.unlockFailedAttempts ?? 0) + 1;
      const isLongLockout = nextFailedAttempts >= UNLOCK_LOCKOUT_THRESHOLD;
      const cooldownMs = isLongLockout ? UNLOCK_LONG_LOCKOUT_MS : UNLOCK_RETRY_COOLDOWN_MS;
      const lockedUntil = new Date(now.getTime() + cooldownMs);

      await this.instanceIdentity.recordFailedUnlockAttempt({
        failedAttempts: nextFailedAttempts,
        lockedUntil,
        attemptedAt: now,
      });

      if (isLongLockout) {
        throw new Error(
          `Token inválido (intento ${nextFailedAttempts}/${UNLOCK_LOCKOUT_THRESHOLD}). ` +
            `Espera 2 días antes de volver a intentar este comando (hasta ${lockedUntil.toISOString()}). El resto del sistema sigue operativo.`,
        );
      }

      throw new Error(
        `Token inválido (intento ${nextFailedAttempts}/${UNLOCK_LOCKOUT_THRESHOLD}). ` +
          `Espera 1 minuto antes de volver a intentar este comando (al 4.º fallo consecutivo la espera sube a 2 días).`,
      );
    }

    const trimmedToken = rawToken.trim();
    const updated = await this.instanceIdentity.markSponsorUnlocked({
      version: verification.version,
      fingerprint: verification.fingerprint,
      unlockedAt: now,
      proofOriginId: current.instanceId,
      proofToken: trimmedToken,
    });

    await this.auditLog.record({
      actorId: null,
      action: "SPONSOR_BUTTON_UNLOCKED",
      targetType: "instance-identity",
      targetIds: [updated.id],
      metadata: {
        actor,
        version: verification.version,
        fingerprint: verification.fingerprint,
      },
    });

    return {
      instanceId: updated.instanceId,
      alreadyUnlocked: false,
      unlockedAt: updated.sponsorUnlockedAt ?? now,
    };
  }
}
