// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  AttemptDecision,
  AttemptPolicy,
  IAttemptThrottleRepository,
} from "../application/ports/repositories/attempt-throttle-repository";
import { lockDurationMs } from "../application/services/attempt-throttle";

/** Doble en memoria con la misma semántica que el repositorio de Mongo. */
export class InMemoryAttemptThrottleRepository implements IAttemptThrottleRepository {
  readonly entries = new Map<string, { attempts: number; lockedUntil: Date | null }>();

  async consume(key: string, policy: AttemptPolicy, now: Date): Promise<AttemptDecision> {
    const entry = this.entries.get(key) ?? { attempts: 0, lockedUntil: null };
    if (entry.lockedUntil && entry.lockedUntil > now) {
      return { allowed: false, retryAfterMs: entry.lockedUntil.getTime() - now.getTime() };
    }
    entry.attempts++;
    const lockMs = lockDurationMs(entry.attempts, policy);
    entry.lockedUntil = lockMs > 0 ? new Date(now.getTime() + lockMs) : null;
    this.entries.set(key, entry);
    return { allowed: true };
  }

  async reset(key: string): Promise<void> {
    this.entries.delete(key);
  }
}
