// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Schema, Types, model } from "mongoose";

export interface AuthSessionDoc {
  userId: Types.ObjectId;
  currentJti: string;
  previousJti: string | null;
  rotatedAt: Date | null;
  expiresAt: Date;
  lastUsedAt: Date;
  userAgent: string | null;
  ip: string | null;
  legacyTokenHash?: string;
  createdAt: Date;
}

const authSessionSchema = new Schema<AuthSessionDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    currentJti: { type: String, required: true },
    previousJti: { type: String, default: null },
    rotatedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
    lastUsedAt: { type: Date, required: true },
    userAgent: { type: String, default: null },
    ip: { type: String, default: null },
    legacyTokenHash: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

// Mongo borra solo las sesiones vencidas.
authSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
authSessionSchema.index({ legacyTokenHash: 1 }, { unique: true, partialFilterExpression: { legacyTokenHash: { $type: "string" } } });

export const AuthSessionModel = model<AuthSessionDoc>("AuthSession", authSessionSchema);
