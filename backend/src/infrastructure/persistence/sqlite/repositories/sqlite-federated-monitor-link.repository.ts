// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  CreateFederatedMonitorLinkData,
  IFederatedMonitorLinkRepository,
} from "../../../../application/ports/repositories/federated-monitor-link-repository";
import { IFederatedMonitorLink } from "../../../../domain/entities/federated-monitor-link";
import { fromMs, fromMsRequired } from "../convert";
import { newId, normalizeId, requireId } from "../ids";
import { SqliteDb } from "../sqlite-db";

interface FederatedMonitorLinkRow {
  id: string;
  local_monitor_id: string;
  federated_instance_id: string;
  remote_monitor_id: string;
  remote_monitor_label: string;
  created_by_id: string;
  created_at: number;
  last_synced_at: number | null;
}

export class SqliteFederatedMonitorLinkRepository implements IFederatedMonitorLinkRepository {
  constructor(
    private readonly db: SqliteDb,
    private readonly now: () => number = Date.now,
  ) {}

  async create(data: CreateFederatedMonitorLinkData): Promise<IFederatedMonitorLink> {
    const now = this.now();
    const localMonitorId = requireId(data.localMonitorId, "localMonitorId");
    const federatedInstanceId = requireId(data.federatedInstanceId, "federatedInstanceId");
    // Idempotente: si el vínculo (monitor local + instancia + monitor remoto) ya existe, se
    // devuelve el que está guardado en vez de fallar (dos pedidos simultáneos con el mismo vínculo).
    return this.db.transaction(() => {
      const inserted = this.db.get<FederatedMonitorLinkRow>(
        `INSERT INTO federated_monitor_links (id, local_monitor_id, federated_instance_id, remote_monitor_id, remote_monitor_label, created_by_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (local_monitor_id, federated_instance_id, remote_monitor_id) DO NOTHING
         RETURNING *`,
        [newId(now), localMonitorId, federatedInstanceId, data.remoteMonitorId, data.remoteMonitorLabel, requireId(data.createdById, "createdById"), now],
      );
      const row =
        inserted ??
        this.db.get<FederatedMonitorLinkRow>(
          "SELECT * FROM federated_monitor_links WHERE local_monitor_id = ? AND federated_instance_id = ? AND remote_monitor_id = ?",
          [localMonitorId, federatedInstanceId, data.remoteMonitorId],
        );
      return toDomain(row!);
    });
  }

  async findAll(): Promise<IFederatedMonitorLink[]> {
    return this.db.all<FederatedMonitorLinkRow>("SELECT * FROM federated_monitor_links ORDER BY created_at DESC, rowid DESC").map(toDomain);
  }

  async findByLocalMonitorId(localMonitorId: string): Promise<IFederatedMonitorLink[]> {
    const key = normalizeId(localMonitorId);
    if (!key) return [];
    return this.db.all<FederatedMonitorLinkRow>("SELECT * FROM federated_monitor_links WHERE local_monitor_id = ? ORDER BY rowid", [key]).map(toDomain);
  }

  async findById(id: string): Promise<IFederatedMonitorLink | null> {
    const key = normalizeId(id);
    if (!key) return null;
    const row = this.db.get<FederatedMonitorLinkRow>("SELECT * FROM federated_monitor_links WHERE id = ?", [key]);
    return row ? toDomain(row) : null;
  }

  async findByFederatedInstanceId(federatedInstanceId: string): Promise<IFederatedMonitorLink[]> {
    const key = normalizeId(federatedInstanceId);
    if (!key) return [];
    return this.db
      .all<FederatedMonitorLinkRow>("SELECT * FROM federated_monitor_links WHERE federated_instance_id = ? ORDER BY rowid", [key])
      .map(toDomain);
  }

  async delete(id: string): Promise<boolean> {
    const key = normalizeId(id);
    if (!key) return false;
    return this.db.run("DELETE FROM federated_monitor_links WHERE id = ?", [key]).changes > 0;
  }

  async deleteByFederatedInstanceId(federatedInstanceId: string): Promise<number> {
    const key = normalizeId(federatedInstanceId);
    if (!key) return 0;
    return this.db.run("DELETE FROM federated_monitor_links WHERE federated_instance_id = ?", [key]).changes;
  }

  async markSynced(id: string, at: Date): Promise<void> {
    const key = normalizeId(id);
    if (!key) return;
    this.db.run("UPDATE federated_monitor_links SET last_synced_at = ? WHERE id = ?", [at.getTime(), key]);
  }
}

function toDomain(row: FederatedMonitorLinkRow): IFederatedMonitorLink {
  return {
    id: row.id,
    localMonitorId: row.local_monitor_id,
    federatedInstanceId: row.federated_instance_id,
    remoteMonitorId: row.remote_monitor_id,
    remoteMonitorLabel: row.remote_monitor_label,
    createdById: row.created_by_id,
    createdAt: fromMsRequired(row.created_at),
    lastSyncedAt: fromMs(row.last_synced_at),
  };
}
