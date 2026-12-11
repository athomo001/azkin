// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { CreateAuthSessionData, IAuthSessionRepository } from "../../../../application/ports/repositories/auth-session-repository";
import { IAuthSession } from "../../../../domain/entities/auth-session";
import { fromMs, fromMsRequired } from "../convert";
import { newId, normalizeId, requireId } from "../ids";
import { SqliteDb } from "../sqlite-db";

interface AuthSessionRow {
  id: string;
  user_id: string;
  current_jti: string;
  previous_jti: string | null;
  rotated_at: number | null;
  expires_at: number;
  last_used_at: number;
  user_agent: string | null;
  ip: string | null;
  legacy_token_hash: string | null;
  created_at: number;
}

export class SqliteAuthSessionRepository implements IAuthSessionRepository {
  constructor(
    private readonly db: SqliteDb,
    private readonly now: () => number = Date.now,
  ) {}

  async create(data: CreateAuthSessionData): Promise<IAuthSession | null> {
    const now = this.now();
    // El índice único parcial sobre legacy_token_hash garantiza que cada refresh token anterior
    // a las sesiones se canjee una sola vez: si ya existe, no se inserta nada y RETURNING no
    // devuelve fila.
    const row = this.db.get<AuthSessionRow>(
      `INSERT INTO auth_sessions (id, user_id, current_jti, expires_at, last_used_at, user_agent, ip, legacy_token_hash, created_at)
       VALUES (:id, :userId, :jti, :expiresAt, :now, :userAgent, :ip, :legacy, :now)
       ON CONFLICT (legacy_token_hash) WHERE legacy_token_hash IS NOT NULL DO NOTHING
       RETURNING *`,
      {
        id: newId(now),
        userId: requireId(data.userId, "userId"),
        jti: data.currentJti,
        expiresAt: data.expiresAt.getTime(),
        userAgent: data.userAgent,
        ip: data.ip,
        legacy: data.legacyTokenHash || null,
        now,
      },
    );
    return row ? toDomain(row) : null;
  }

  async findActiveByLegacyTokenHash(legacyTokenHash: string): Promise<IAuthSession | null> {
    const row = this.db.get<AuthSessionRow>(
      "SELECT * FROM auth_sessions WHERE legacy_token_hash = ? AND expires_at > ?",
      [legacyTokenHash, this.now()],
    );
    return row ? toDomain(row) : null;
  }

  async findActiveById(id: string): Promise<IAuthSession | null> {
    const key = normalizeId(id);
    if (!key) return null;
    const row = this.db.get<AuthSessionRow>("SELECT * FROM auth_sessions WHERE id = ? AND expires_at > ?", [key, this.now()]);
    return row ? toDomain(row) : null;
  }

  async rotate(id: string, expectedJti: string, newJti: string, expiresAt: Date): Promise<IAuthSession | null> {
    const key = normalizeId(id);
    if (!key) return null;
    // UPDATE condicional sobre el jti vigente: de dos renovaciones simultáneas con el mismo
    // token solo una encuentra `current_jti = expectedJti`; la otra recibe null.
    const row = this.db.get<AuthSessionRow>(
      `UPDATE auth_sessions
       SET previous_jti = current_jti, current_jti = :newJti, rotated_at = :now, last_used_at = :now, expires_at = :expiresAt
       WHERE id = :id AND current_jti = :expectedJti AND expires_at > :now
       RETURNING *`,
      { id: key, expectedJti, newJti, expiresAt: expiresAt.getTime(), now: this.now() },
    );
    return row ? toDomain(row) : null;
  }

  async delete(id: string): Promise<void> {
    const key = normalizeId(id);
    if (!key) return;
    this.db.run("DELETE FROM auth_sessions WHERE id = ?", [key]);
  }

  async deleteAllForUser(userId: string): Promise<number> {
    const user = normalizeId(userId);
    if (!user) return 0;
    return this.db.run("DELETE FROM auth_sessions WHERE user_id = ?", [user]).changes;
  }
}

function toDomain(row: AuthSessionRow): IAuthSession {
  return {
    id: row.id,
    userId: row.user_id,
    currentJti: row.current_jti,
    previousJti: row.previous_jti,
    rotatedAt: fromMs(row.rotated_at),
    expiresAt: fromMsRequired(row.expires_at),
    createdAt: fromMsRequired(row.created_at),
    lastUsedAt: fromMsRequired(row.last_used_at),
    userAgent: row.user_agent,
    ip: row.ip,
  };
}
