// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Schema, model } from "mongoose";

export interface InstanceIdentityDoc {
  instanceId: string;
  sponsorButtonUnlocked: boolean;
  sponsorUnlockedAt: Date | null;
  sponsorUnlockVersion: string | null;
  sponsorUnlockFingerprint: string | null;
  sponsorProofOriginId: string | null;
  sponsorProofToken: string | null;
  unlockFailedAttempts: number;
  unlockLockedUntil: Date | null;
  lastUnlockAttemptAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

// Documento único (singleton) — distinto de ...001..005 usados por otras colecciones singleton.
export const INSTANCE_IDENTITY_SINGLETON_ID = "000000000000000000000006";

const instanceIdentitySchema = new Schema<InstanceIdentityDoc>(
  {
    instanceId: { type: String, required: true, immutable: true },
    sponsorButtonUnlocked: { type: Boolean, default: false, required: true },
    sponsorUnlockedAt: { type: Date, default: null },
    sponsorUnlockVersion: { type: String, default: null },
    sponsorUnlockFingerprint: { type: String, default: null },
    sponsorProofOriginId: { type: String, default: null },
    sponsorProofToken: { type: String, default: null },
    unlockFailedAttempts: { type: Number, default: 0, required: true },
    unlockLockedUntil: { type: Date, default: null },
    lastUnlockAttemptAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

export const InstanceIdentityModel = model<InstanceIdentityDoc>("InstanceIdentity", instanceIdentitySchema);
