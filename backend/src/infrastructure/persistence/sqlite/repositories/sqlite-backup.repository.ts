// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { CreateBackupData, IBackupRepository } from "../../../../application/ports/repositories/backup-repository";
import { BackupStrategy, IBackup, IBackupPayload } from "../../../../domain/entities/backup";
import { PLAINTEXT_SECRETS, StoredSecrets } from "../../stored-secrets";
import { fromJson, fromMsRequired, toJson } from "../convert";
import { newId, normalizeId, requireId } from "../ids";
import { SqliteDb } from "../sqlite-db";

interface BackupRow {
  id: string;
  user_id: string;
  strategy: BackupStrategy;
  payload: string;
  created_at: number;
}

/**
 * Respaldos de configuración guardados en la instancia. Con cifrado activo el payload completo se
 * guarda como un único texto cifrado; la columna lo contiene como string JSON.
 */
export class SqliteBackupRepository implements IBackupRepository {
  constructor(
    private readonly db: SqliteDb,
    private readonly secrets: StoredSecrets = PLAINTEXT_SECRETS,
    private readonly now: () => number = Date.now,
  ) {}

  async create(data: CreateBackupData): Promise<IBackup> {
    const now = this.now();
    const row = this.db.get<BackupRow>(
      `INSERT INTO backups (id, user_id, strategy, payload, created_at)
       VALUES (:id, :userId, :strategy, :payload, :now)
       RETURNING *`,
      {
        id: newId(now),
        userId: requireId(data.userId, "userId"),
        strategy: data.strategy,
        payload: toJson(this.secrets.sealPayload(data.payload)),
        now,
      },
    );
    return this.toDomain(row!);
  }

  async findAll(): Promise<IBackup[]> {
    return this.db.all<BackupRow>("SELECT * FROM backups ORDER BY created_at DESC, id DESC").map((row) => this.toDomain(row));
  }

  async findById(id: string): Promise<IBackup | null> {
    const key = normalizeId(id);
    if (!key) return null;
    const row = this.db.get<BackupRow>("SELECT * FROM backups WHERE id = ?", [key]);
    return row ? this.toDomain(row) : null;
  }

  async deleteAll(): Promise<number> {
    return this.db.run("DELETE FROM backups").changes;
  }

  async deleteById(id: string): Promise<boolean> {
    const key = normalizeId(id);
    if (!key) return false;
    return this.db.run("DELETE FROM backups WHERE id = ?", [key]).changes > 0;
  }

  private toDomain(row: BackupRow): IBackup {
    return {
      id: row.id,
      userId: row.user_id,
      strategy: row.strategy,
      payload: this.secrets.openPayload<IBackupPayload>(fromJson<unknown>(row.payload, null)),
      createdAt: fromMsRequired(row.created_at),
    };
  }
}
