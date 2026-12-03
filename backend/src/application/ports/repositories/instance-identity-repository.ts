// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IInstanceIdentity } from "../../../domain/entities/instance-identity";

export interface UnlockSponsorData {
  version: string;
  fingerprint: string;
  unlockedAt: Date;
  proofOriginId: string;
  proofToken: string;
}

export interface RecordFailedUnlockData {
  failedAttempts: number;
  lockedUntil: Date;
  attemptedAt: Date;
}

export interface IInstanceIdentityRepository {
  getOrCreate(generateId: () => string): Promise<IInstanceIdentity>;
  findCurrent(): Promise<IInstanceIdentity | null>;
  markSponsorUnlocked(data: UnlockSponsorData): Promise<IInstanceIdentity>;
  recordFailedUnlockAttempt(data: RecordFailedUnlockData): Promise<IInstanceIdentity>;
}
