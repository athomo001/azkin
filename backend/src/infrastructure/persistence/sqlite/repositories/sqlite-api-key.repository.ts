// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { CreateApiKeyData, IApiKeyRepository } from "../../../../application/ports/repositories/api-key-repository";
import { ApiKeyScope, IApiKey } from "../../../../domain/entities/api-key";
import { fromJson, fromMs, fromMsRequired, toJson } from "../convert";
import { newId, normalizeId, requireId } from "../ids";
import { SqliteDb } from "../sqlite-db";

interface ApiKeyRow {
  id: string;
  admin_id: string;
  name: string;
  key_hash: string;
  key_prefix: string;
  scopes: string;
  last_used_at: number | null;
  revoked_at: number | null;
  created_at: number;
}

export class SqliteApiKeyRepository implements IApiKeyRepository {
  constructor(
    private readonly db: SqliteDb,
    private readonly now: () => number = Date.now,
  ) {}

  async create(data: CreateApiKeyData): Promise<IApiKey> {
    const now = this.now();
    const row = this.db.get<ApiKeyRow>(
      `INSERT INTO api_keys (id, admin_id, name, key_hash, key_prefix, scopes, created_at)
       VALUES (:id, :adminId, :name, :keyHash, :keyPrefix, :scopes, :now)
       RETURNING *`,
      {
        id: newId(now),
        adminId: requireId(data.adminId, "adminId"),
        name: data.name,
        keyHash: data.keyHash,
        keyPrefix: data.keyPrefix,
        scopes: toJson(data.scopes),
        now,
      },
    );
    return toDomain(row!);
  }

  async findByHash(keyHash: string): Promise<IApiKey | null> {
    const row = this.db.get<ApiKeyRow>("SELECT * FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL", [keyHash]);
    return row ? toDomain(row) : null;
  }

  async findAllByAdmin(adminId: string): Promise<IApiKey[]> {
    const admin = normalizeId(adminId);
    if (!admin) return [];
    return this.db.all<ApiKeyRow>("SELECT * FROM api_keys WHERE admin_id = ? ORDER BY created_at DESC, id DESC", [admin]).map(toDomain);
  }

  async revoke(adminId: string, id: string): Promise<boolean> {
    const key = normalizeId(id);
    const admin = normalizeId(adminId);
    if (!key || !admin) return false;
    return this.db.run("UPDATE api_keys SET revoked_at = ? WHERE id = ? AND admin_id = ? AND revoked_at IS NULL", [this.now(), key, admin]).changes > 0;
  }

  async delete(adminId: string, id: string): Promise<boolean> {
    const key = normalizeId(id);
    const admin = normalizeId(adminId);
    if (!key || !admin) return false;
    return this.db.run("DELETE FROM api_keys WHERE id = ? AND admin_id = ?", [key, admin]).changes > 0;
  }

  async touchLastUsed(id: string): Promise<void> {
    const key = normalizeId(id);
    if (!key) return;
    this.db.run("UPDATE api_keys SET last_used_at = ? WHERE id = ?", [this.now(), key]);
  }

  async deleteAll(): Promise<number> {
    return this.db.run("DELETE FROM api_keys").changes;
  }
}

function toDomain(row: ApiKeyRow): IApiKey {
  return {
    id: row.id,
    adminId: row.admin_id,
    name: row.name,
    keyHash: row.key_hash,
    keyPrefix: row.key_prefix,
    scopes: fromJson<ApiKeyScope[]>(row.scopes, []),
    lastUsedAt: fromMs(row.last_used_at),
    createdAt: fromMsRequired(row.created_at),
    revokedAt: fromMs(row.revoked_at),
  };
}
