// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { CreateAuthSessionData, IAuthSessionRepository } from "../application/ports/repositories/auth-session-repository";
import { IAuthSession } from "../domain/entities/auth-session";

/** Repositorio de sesiones en memoria para tests, con la misma semántica que el de Mongo. */
export class InMemoryAuthSessionRepository implements IAuthSessionRepository {
  readonly sessions = new Map<string, IAuthSession>();
  private readonly legacyHashes = new Map<string, string>();
  private nextId = 1;

  constructor(private readonly now: () => Date = () => new Date()) {}

  async create(data: CreateAuthSessionData): Promise<IAuthSession | null> {
    if (data.legacyTokenHash && this.legacyHashes.has(data.legacyTokenHash)) return null;
    const now = this.now();
    const session: IAuthSession = {
      id: `session-${this.nextId++}`,
      userId: data.userId,
      currentJti: data.currentJti,
      previousJti: null,
      rotatedAt: null,
      expiresAt: data.expiresAt,
      createdAt: now,
      lastUsedAt: now,
      userAgent: data.userAgent,
      ip: data.ip,
    };
    this.sessions.set(session.id, session);
    if (data.legacyTokenHash) this.legacyHashes.set(data.legacyTokenHash, session.id);
    return { ...session };
  }

  async findActiveByLegacyTokenHash(legacyTokenHash: string): Promise<IAuthSession | null> {
    const id = this.legacyHashes.get(legacyTokenHash);
    return id ? this.findActiveById(id) : null;
  }

  async findActiveById(id: string): Promise<IAuthSession | null> {
    const session = this.sessions.get(id);
    return session && session.expiresAt > this.now() ? { ...session } : null;
  }

  async rotate(id: string, expectedJti: string, newJti: string, expiresAt: Date): Promise<IAuthSession | null> {
    const session = this.sessions.get(id);
    if (!session || session.currentJti !== expectedJti || session.expiresAt <= this.now()) return null;
    const now = this.now();
    Object.assign(session, { previousJti: expectedJti, currentJti: newJti, rotatedAt: now, lastUsedAt: now, expiresAt });
    return { ...session };
  }

  async delete(id: string): Promise<void> {
    this.sessions.delete(id);
  }

  async deleteAllForUser(userId: string): Promise<number> {
    let count = 0;
    for (const [id, session] of this.sessions) {
      if (session.userId === userId) {
        this.sessions.delete(id);
        count++;
      }
    }
    return count;
  }
}
