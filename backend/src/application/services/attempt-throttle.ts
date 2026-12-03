// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { AttemptPolicy, IAttemptThrottleRepository } from "../ports/repositories/attempt-throttle-repository";
import { TooManyAttemptsError } from "../../domain/errors/domain-error";
import { sha256Hex } from "./hashing";

const MINUTE = 60_000;

/**
 * Login (QA-046): 4 intentos libres; desde el 5.º, 1 min de espera que se duplica hasta 15 min.
 * Limita la fuerza bruta distribuida (muchas IPs contra una cuenta) que el límite por IP no ve.
 * El tope de 15 min acota cuánto puede un atacante dejar afuera al dueño de la cuenta.
 */
export const LOGIN_ATTEMPT_POLICY: AttemptPolicy = {
  freeAttempts: 4,
  baseLockMs: MINUTE,
  maxLockMs: 15 * MINUTE,
  resetAfterMs: 24 * 60 * MINUTE,
};

/** Recuperación de contraseña: un correo cada 2 minutos por dirección. */
export const PASSWORD_RESET_EMAIL_POLICY: AttemptPolicy = {
  freeAttempts: 0,
  baseLockMs: 2 * MINUTE,
  maxLockMs: 2 * MINUTE,
  resetAfterMs: 60 * MINUTE,
};

/** Clave estable y sin datos personales en claro (la colección no guarda emails). */
export function throttleKey(scope: string, value: string): string {
  return `${scope}:${sha256Hex(value.trim().toLowerCase())}`;
}

export class AttemptThrottle {
  constructor(
    private readonly repo: IAttemptThrottleRepository,
    private readonly policy: AttemptPolicy,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Cuenta el intento o lanza `TooManyAttemptsError` si la clave está en espera. */
  async consume(key: string): Promise<void> {
    const decision = await this.repo.consume(key, this.policy, this.now());
    if (!decision.allowed) {
      throw new TooManyAttemptsError(Math.max(1, Math.ceil(decision.retryAfterMs / 1000)));
    }
  }

  /** Igual que `consume`, pero devuelve false en vez de lanzar. */
  async tryConsume(key: string): Promise<boolean> {
    const decision = await this.repo.consume(key, this.policy, this.now());
    return decision.allowed;
  }

  async reset(key: string): Promise<void> {
    await this.repo.reset(key);
  }
}

/** Espera que corresponde al intento número `attempt` (1-based); 0 si todavía es libre. */
export function lockDurationMs(attempt: number, policy: AttemptPolicy): number {
  if (attempt <= policy.freeAttempts) return 0;
  return Math.min(policy.maxLockMs, policy.baseLockMs * 2 ** (attempt - policy.freeAttempts - 1));
}
