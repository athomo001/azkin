// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Schema, model } from "mongoose";

export interface AttemptThrottleDoc {
  key: string;
  attempts: number;
  lockedUntil: Date | null;
  expiresAt: Date;
}

const attemptThrottleSchema = new Schema<AttemptThrottleDoc>(
  {
    key: { type: String, required: true, unique: true },
    attempts: { type: Number, required: true, default: 0 },
    lockedUntil: { type: Date, default: null },
    // Índice TTL: los contadores sin actividad se borran solos.
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
  },
  { versionKey: false, collection: "attempt_throttles" },
);

export const AttemptThrottleModel = model<AttemptThrottleDoc>("AttemptThrottle", attemptThrottleSchema);
