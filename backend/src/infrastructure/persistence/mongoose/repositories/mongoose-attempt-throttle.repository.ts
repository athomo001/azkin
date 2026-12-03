// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  AttemptDecision,
  AttemptPolicy,
  IAttemptThrottleRepository,
} from "../../../../application/ports/repositories/attempt-throttle-repository";
import { AttemptThrottleModel } from "../schemas/attempt-throttle.schema";

export class MongooseAttemptThrottleRepository implements IAttemptThrottleRepository {
  async consume(key: string, policy: AttemptPolicy, now: Date): Promise<AttemptDecision> {
    const expiresAt = new Date(now.getTime() + policy.resetAfterMs);
    try {
      await AttemptThrottleModel.updateOne(
        { key },
        { $setOnInsert: { key, attempts: 0, lockedUntil: null, expiresAt } },
        { upsert: true },
      );
    } catch (err) {
      // Dos primeros intentos simultáneos: uno inserta y el otro choca con el índice único.
      if ((err as { code?: number }).code !== 11000) throw err;
    }

    // Un único update condicional: solo cuenta si la clave no está en espera, y en el mismo paso
    // calcula la nueva espera con el contador ya incrementado.
    const attemptsAfter = { $add: [{ $ifNull: ["$attempts", 0] }, 1] };
    const lockMs = {
      $min: [policy.maxLockMs, { $multiply: [policy.baseLockMs, { $pow: [2, { $subtract: [attemptsAfter, policy.freeAttempts + 1] }] }] }],
    };
    const counted = await AttemptThrottleModel.findOneAndUpdate(
      { key, $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }] },
      [
        {
          $set: {
            lockedUntil: { $cond: [{ $gt: [attemptsAfter, policy.freeAttempts] }, { $add: [now, lockMs] }, null] },
            attempts: attemptsAfter,
            expiresAt,
          },
        },
      ],
      { new: true, updatePipeline: true },
    );
    if (counted) return { allowed: true };

    const current = await AttemptThrottleModel.findOne({ key }, { lockedUntil: 1 }).lean();
    const retryAfterMs = current?.lockedUntil ? current.lockedUntil.getTime() - now.getTime() : 1000;
    return { allowed: false, retryAfterMs: Math.max(retryAfterMs, 1000) };
  }

  async reset(key: string): Promise<void> {
    await AttemptThrottleModel.deleteOne({ key });
  }
}
