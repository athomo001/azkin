// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  IInstanceIdentityRepository,
  RecordFailedUnlockData,
  UnlockSponsorData,
} from "../../../../application/ports/repositories/instance-identity-repository";
import { IInstanceIdentity } from "../../../../domain/entities/instance-identity";
import { fromBool, fromMs, fromMsRequired, toMs } from "../convert";
import { SqliteDb } from "../sqlite-db";
import { SINGLETON_IDS } from "./singleton-ids";

interface InstanceIdentityRow {
  id: string;
  instance_id: string;
  sponsor_button_unlocked: number;
  sponsor_unlocked_at: number | null;
  sponsor_unlock_version: string | null;
  sponsor_unlock_fingerprint: string | null;
  sponsor_proof_origin_id: string | null;
  sponsor_proof_token: string | null;
  unlock_failed_attempts: number;
  unlock_locked_until: number | null;
  last_unlock_attempt_at: number | null;
  created_at: number;
  updated_at: number;
}

const MISSING_IDENTITY = "No existe identidad de instancia registrada";

export class SqliteInstanceIdentityRepository implements IInstanceIdentityRepository {
  constructor(
    private readonly db: SqliteDb,
    private readonly now: () => number = Date.now,
  ) {}

  /** Crea la identidad la primera vez; después devuelve siempre la misma (`instance_id` es inmutable). */
  async getOrCreate(generateId: () => string): Promise<IInstanceIdentity> {
    const now = this.now();
    this.db.run(
      `INSERT INTO instance_identity (id, instance_id, created_at, updated_at)
       VALUES (:id, :instanceId, :now, :now)
       ON CONFLICT (id) DO NOTHING`,
      { id: SINGLETON_IDS.instanceIdentity, instanceId: generateId(), now },
    );
    return toDomain(this.current()!);
  }

  async findCurrent(): Promise<IInstanceIdentity | null> {
    const row = this.current();
    return row ? toDomain(row) : null;
  }

  async markSponsorUnlocked(data: UnlockSponsorData): Promise<IInstanceIdentity> {
    const row = this.db.get<InstanceIdentityRow>(
      `UPDATE instance_identity SET
         sponsor_button_unlocked = 1,
         sponsor_unlocked_at = :unlockedAt,
         sponsor_unlock_version = :version,
         sponsor_unlock_fingerprint = :fingerprint,
         sponsor_proof_origin_id = :originId,
         sponsor_proof_token = :token,
         unlock_failed_attempts = 0,
         unlock_locked_until = NULL,
         updated_at = :now
       WHERE id = :id
       RETURNING *`,
      {
        id: SINGLETON_IDS.instanceIdentity,
        unlockedAt: toMs(data.unlockedAt),
        version: data.version,
        fingerprint: data.fingerprint,
        originId: data.proofOriginId,
        token: data.proofToken,
        now: this.now(),
      },
    );
    if (!row) throw new Error(MISSING_IDENTITY);
    return toDomain(row);
  }

  async recordFailedUnlockAttempt(data: RecordFailedUnlockData): Promise<IInstanceIdentity> {
    const row = this.db.get<InstanceIdentityRow>(
      `UPDATE instance_identity SET
         unlock_failed_attempts = :attempts,
         unlock_locked_until = :lockedUntil,
         last_unlock_attempt_at = :attemptedAt,
         updated_at = :now
       WHERE id = :id
       RETURNING *`,
      {
        id: SINGLETON_IDS.instanceIdentity,
        attempts: data.failedAttempts,
        lockedUntil: toMs(data.lockedUntil),
        attemptedAt: toMs(data.attemptedAt),
        now: this.now(),
      },
    );
    if (!row) throw new Error(MISSING_IDENTITY);
    return toDomain(row);
  }

  private current(): InstanceIdentityRow | undefined {
    return this.db.get<InstanceIdentityRow>("SELECT * FROM instance_identity WHERE id = ?", [SINGLETON_IDS.instanceIdentity]);
  }
}

function toDomain(row: InstanceIdentityRow): IInstanceIdentity {
  return {
    id: row.id,
    instanceId: row.instance_id,
    sponsorButtonUnlocked: fromBool(row.sponsor_button_unlocked),
    sponsorUnlockedAt: fromMs(row.sponsor_unlocked_at),
    sponsorUnlockVersion: row.sponsor_unlock_version,
    sponsorUnlockFingerprint: row.sponsor_unlock_fingerprint,
    sponsorProofOriginId: row.sponsor_proof_origin_id,
    sponsorProofToken: row.sponsor_proof_token,
    unlockFailedAttempts: row.unlock_failed_attempts,
    unlockLockedUntil: fromMs(row.unlock_locked_until),
    lastUnlockAttemptAt: fromMs(row.last_unlock_attempt_at),
    createdAt: fromMsRequired(row.created_at),
    updatedAt: fromMsRequired(row.updated_at),
  };
}
