// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { HydratedDocument, Types } from "mongoose";
import { CreateAuthSessionData, IAuthSessionRepository } from "../../../../application/ports/repositories/auth-session-repository";
import { IAuthSession } from "../../../../domain/entities/auth-session";
import { AuthSessionDoc, AuthSessionModel } from "../schemas/auth-session.schema";
import { toDomainId } from "../to-domain-id";

const DUPLICATE_KEY = 11000;

export class MongooseAuthSessionRepository implements IAuthSessionRepository {
  async create(data: CreateAuthSessionData): Promise<IAuthSession | null> {
    const now = new Date();
    try {
      const doc = await AuthSessionModel.create({
        userId: new Types.ObjectId(data.userId),
        currentJti: data.currentJti,
        expiresAt: data.expiresAt,
        lastUsedAt: now,
        userAgent: data.userAgent,
        ip: data.ip,
        ...(data.legacyTokenHash ? { legacyTokenHash: data.legacyTokenHash } : {}),
      });
      return this.toDomain(doc);
    } catch (err) {
      if ((err as { code?: number }).code === DUPLICATE_KEY) return null;
      throw err;
    }
  }

  async findActiveByLegacyTokenHash(legacyTokenHash: string): Promise<IAuthSession | null> {
    const doc = await AuthSessionModel.findOne({ legacyTokenHash, expiresAt: { $gt: new Date() } });
    return doc ? this.toDomain(doc) : null;
  }

  async findActiveById(id: string): Promise<IAuthSession | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    const doc = await AuthSessionModel.findOne({ _id: id, expiresAt: { $gt: new Date() } });
    return doc ? this.toDomain(doc) : null;
  }

  async rotate(id: string, expectedJti: string, newJti: string, expiresAt: Date): Promise<IAuthSession | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    const now = new Date();
    const doc = await AuthSessionModel.findOneAndUpdate(
      { _id: id, currentJti: expectedJti, expiresAt: { $gt: now } },
      { $set: { previousJti: expectedJti, currentJti: newJti, rotatedAt: now, lastUsedAt: now, expiresAt } },
      { new: true },
    );
    return doc ? this.toDomain(doc) : null;
  }

  async delete(id: string): Promise<void> {
    if (!Types.ObjectId.isValid(id)) return;
    await AuthSessionModel.deleteOne({ _id: id });
  }

  async deleteAllForUser(userId: string): Promise<number> {
    if (!Types.ObjectId.isValid(userId)) return 0;
    const result = await AuthSessionModel.deleteMany({ userId });
    return result.deletedCount;
  }

  private toDomain(doc: HydratedDocument<AuthSessionDoc>): IAuthSession {
    return {
      id: toDomainId(doc._id),
      userId: toDomainId(doc.userId),
      currentJti: doc.currentJti,
      previousJti: doc.previousJti ?? null,
      rotatedAt: doc.rotatedAt ?? null,
      expiresAt: doc.expiresAt,
      createdAt: doc.createdAt,
      lastUsedAt: doc.lastUsedAt,
      userAgent: doc.userAgent ?? null,
      ip: doc.ip ?? null,
    };
  }
}
