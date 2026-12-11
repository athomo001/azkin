// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  CreateFederatedInstanceData,
  IFederatedInstanceRepository,
  IFederationSecretReencryptionRepository,
} from "../../../../application/ports/repositories/federated-instance-repository";
import { FederatedInstanceStatus, IFederatedInstance } from "../../../../domain/entities/federated-instance";
import { fromBool, fromMs, fromMsRequired, toBool } from "../convert";
import { newId, normalizeId, requireId } from "../ids";
import { SqliteDb } from "../sqlite-db";

interface FederatedInstanceRow {
  id: string;
  label: string;
  remote_url: string;
  remote_secret_encrypted: string;
  status: FederatedInstanceStatus;
  created_by_id: string;
  created_at: number;
  revoked_at: number | null;
  last_successful_sync_at: number | null;
  notified_down: number;
}

export class SqliteFederatedInstanceRepository implements IFederatedInstanceRepository, IFederationSecretReencryptionRepository {
  constructor(
    private readonly db: SqliteDb,
    private readonly now: () => number = Date.now,
  ) {}

  async create(data: CreateFederatedInstanceData): Promise<IFederatedInstance> {
    const now = this.now();
    const row = this.db.get<FederatedInstanceRow>(
      `INSERT INTO federated_instances (id, label, remote_url, remote_secret_encrypted, status, created_by_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       RETURNING *`,
      [newId(now), data.label, data.remoteUrl, data.remoteSecretEncrypted, data.status ?? "enrolled", requireId(data.createdById, "createdById"), now],
    );
    return toDomain(row!);
  }

  async findAll(): Promise<IFederatedInstance[]> {
    return this.db.all<FederatedInstanceRow>("SELECT * FROM federated_instances ORDER BY created_at DESC, rowid DESC").map(toDomain);
  }

  async findById(id: string): Promise<IFederatedInstance | null> {
    const key = normalizeId(id);
    if (!key) return null;
    const row = this.db.get<FederatedInstanceRow>("SELECT * FROM federated_instances WHERE id = ?", [key]);
    return row ? toDomain(row) : null;
  }

  async countActive(): Promise<number> {
    return this.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM federated_instances WHERE status = 'enrolled'")!.n;
  }

  async revoke(id: string): Promise<IFederatedInstance | null> {
    return this.updateReturning(id, "status = 'revoked', revoked_at = ?", [this.now()]);
  }

  async reactivate(id: string): Promise<IFederatedInstance | null> {
    return this.updateReturning(id, "status = 'enrolled', revoked_at = NULL", []);
  }

  async delete(id: string): Promise<boolean> {
    const key = normalizeId(id);
    if (!key) return false;
    return this.db.run("DELETE FROM federated_instances WHERE id = ?", [key]).changes > 0;
  }

  async findAllActive(): Promise<IFederatedInstance[]> {
    return this.db.all<FederatedInstanceRow>("SELECT * FROM federated_instances WHERE status = 'enrolled' ORDER BY rowid").map(toDomain);
  }

  async markSyncSuccess(id: string, at: Date): Promise<void> {
    await this.updateReturning(id, "last_successful_sync_at = ?", [at.getTime()]);
  }

  async setNotifiedDown(id: string, notifiedDown: boolean): Promise<void> {
    await this.updateReturning(id, "notified_down = ?", [toBool(notifiedDown)]);
  }

  async updateEncryptedSecret(id: string, remoteSecretEncrypted: string): Promise<void> {
    await this.updateReturning(id, "remote_secret_encrypted = ?", [remoteSecretEncrypted]);
  }

  private async updateReturning(id: string, set: string, params: (string | number)[]): Promise<IFederatedInstance | null> {
    const key = normalizeId(id);
    if (!key) return null;
    const row = this.db.get<FederatedInstanceRow>(`UPDATE federated_instances SET ${set} WHERE id = ? RETURNING *`, [...params, key]);
    return row ? toDomain(row) : null;
  }
}

function toDomain(row: FederatedInstanceRow): IFederatedInstance {
  return {
    id: row.id,
    label: row.label,
    remoteUrl: row.remote_url,
    remoteSecretEncrypted: row.remote_secret_encrypted,
    status: row.status,
    createdById: row.created_by_id,
    createdAt: fromMsRequired(row.created_at),
    revokedAt: fromMs(row.revoked_at),
    lastSuccessfulSyncAt: fromMs(row.last_successful_sync_at),
    notifiedDown: fromBool(row.notified_down),
  };
}
