// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  AttemptDecision,
  AttemptPolicy,
  IAttemptThrottleRepository,
} from "../../../../application/ports/repositories/attempt-throttle-repository";
import { SqliteDb } from "../sqlite-db";

interface ThrottleRow {
  attempts: number;
  locked_until: number | null;
  expires_at: number;
}

/** Espera mínima informada al bloquear, igual que la implementación Mongo. */
const MIN_RETRY_MS = 1000;

export class SqliteAttemptThrottleRepository implements IAttemptThrottleRepository {
  constructor(private readonly db: SqliteDb) {}

  async consume(key: string, policy: AttemptPolicy, now: Date): Promise<AttemptDecision> {
    const nowMs = now.getTime();
    // Lectura y escritura en la misma transacción síncrona: ninguna otra petición puede
    // intercalarse entre ver el contador y dejarlo bloqueado.
    return this.db.transaction(() => {
      const row = this.db.get<ThrottleRow>("SELECT attempts, locked_until, expires_at FROM attempt_throttles WHERE key = ?", [key]);
      // Una fila vencida que la purga todavía no borró cuenta como clave nueva.
      const current = row && row.expires_at > nowMs ? row : null;

      if (current?.locked_until != null && current.locked_until > nowMs) {
        return { allowed: false, retryAfterMs: Math.max(current.locked_until - nowMs, MIN_RETRY_MS) } as const;
      }

      const attempts = (current?.attempts ?? 0) + 1;
      const lockedUntil = attempts > policy.freeAttempts ? nowMs + lockDuration(attempts, policy) : null;
      this.db.run(
        `INSERT INTO attempt_throttles (key, attempts, locked_until, expires_at) VALUES (:key, :attempts, :lockedUntil, :expiresAt)
         ON CONFLICT (key) DO UPDATE SET attempts = excluded.attempts, locked_until = excluded.locked_until, expires_at = excluded.expires_at`,
        { key, attempts, lockedUntil, expiresAt: nowMs + policy.resetAfterMs },
      );
      return { allowed: true } as const;
    });
  }

  async reset(key: string): Promise<void> {
    this.db.run("DELETE FROM attempt_throttles WHERE key = ?", [key]);
  }
}

/** base · 2^(intentos − libres − 1), con tope en maxLockMs (el exponente se acota para no dar Infinity·0). */
function lockDuration(attempts: number, policy: AttemptPolicy): number {
  const exponent = Math.min(attempts - policy.freeAttempts - 1, 52);
  return Math.min(policy.maxLockMs, policy.baseLockMs * 2 ** exponent);
}
