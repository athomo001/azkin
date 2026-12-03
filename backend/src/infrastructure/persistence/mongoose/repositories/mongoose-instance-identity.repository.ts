// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { HydratedDocument } from "mongoose";
import {
  IInstanceIdentityRepository,
  RecordFailedUnlockData,
  UnlockSponsorData,
} from "../../../../application/ports/repositories/instance-identity-repository";
import { IInstanceIdentity } from "../../../../domain/entities/instance-identity";
import {
  INSTANCE_IDENTITY_SINGLETON_ID,
  InstanceIdentityDoc,
  InstanceIdentityModel,
} from "../schemas/instance-identity.schema";
import { toDomainId } from "../to-domain-id";

export class MongooseInstanceIdentityRepository implements IInstanceIdentityRepository {
  async getOrCreate(generateId: () => string): Promise<IInstanceIdentity> {
    const doc = await InstanceIdentityModel.findOneAndUpdate(
      { _id: INSTANCE_IDENTITY_SINGLETON_ID },
      {
        $setOnInsert: {
          instanceId: generateId(),
          sponsorButtonUnlocked: false,
          sponsorUnlockedAt: null,
          sponsorUnlockVersion: null,
          sponsorUnlockFingerprint: null,
          sponsorProofOriginId: null,
          sponsorProofToken: null,
          unlockFailedAttempts: 0,
          unlockLockedUntil: null,
          lastUnlockAttemptAt: null,
        },
      },
      { new: true, upsert: true },
    );
    return this.toDomain(doc!);
  }

  async findCurrent(): Promise<IInstanceIdentity | null> {
    const doc = await InstanceIdentityModel.findById(INSTANCE_IDENTITY_SINGLETON_ID);
    return doc ? this.toDomain(doc) : null;
  }

  async markSponsorUnlocked(data: UnlockSponsorData): Promise<IInstanceIdentity> {
    const doc = await InstanceIdentityModel.findByIdAndUpdate(
      INSTANCE_IDENTITY_SINGLETON_ID,
      {
        $set: {
          sponsorButtonUnlocked: true,
          sponsorUnlockedAt: data.unlockedAt,
          sponsorUnlockVersion: data.version,
          sponsorUnlockFingerprint: data.fingerprint,
          sponsorProofOriginId: data.proofOriginId,
          sponsorProofToken: data.proofToken,
          unlockFailedAttempts: 0,
          unlockLockedUntil: null,
        },
      },
      { new: true },
    );
    if (!doc) {
      throw new Error("No existe identidad de instancia registrada en MongoDB");
    }
    return this.toDomain(doc);
  }

  async recordFailedUnlockAttempt(data: RecordFailedUnlockData): Promise<IInstanceIdentity> {
    const doc = await InstanceIdentityModel.findByIdAndUpdate(
      INSTANCE_IDENTITY_SINGLETON_ID,
      {
        $set: {
          unlockFailedAttempts: data.failedAttempts,
          unlockLockedUntil: data.lockedUntil,
          lastUnlockAttemptAt: data.attemptedAt,
        },
      },
      { new: true },
    );
    if (!doc) {
      throw new Error("No existe identidad de instancia registrada en MongoDB");
    }
    return this.toDomain(doc);
  }

  private toDomain(doc: HydratedDocument<InstanceIdentityDoc>): IInstanceIdentity {
    return {
      id: toDomainId(doc._id),
      instanceId: doc.instanceId,
      sponsorButtonUnlocked: Boolean(doc.sponsorButtonUnlocked),
      sponsorUnlockedAt: doc.sponsorUnlockedAt ?? null,
      sponsorUnlockVersion: doc.sponsorUnlockVersion ?? null,
      sponsorUnlockFingerprint: doc.sponsorUnlockFingerprint ?? null,
      sponsorProofOriginId: doc.sponsorProofOriginId ?? null,
      sponsorProofToken: doc.sponsorProofToken ?? null,
      unlockFailedAttempts: doc.unlockFailedAttempts ?? 0,
      unlockLockedUntil: doc.unlockLockedUntil ?? null,
      lastUnlockAttemptAt: doc.lastUnlockAttemptAt ?? null,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }
}
