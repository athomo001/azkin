// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  CreateMaintenanceWindowData,
  IMaintenanceRepository,
  UpdateMaintenanceWindowData,
} from "../../../../application/ports/repositories/maintenance-repository";
import { IMaintenanceScope, IMaintenanceWindow, MaintenanceMode } from "../../../../domain/entities/maintenance-window";
import { fromJson, fromMs, fromMsRequired, toJson, toMs } from "../convert";
import { newId, normalizeId, requireId } from "../ids";
import { SqliteDb } from "../sqlite-db";
import { setClause, SqlValue } from "./update-set";

interface MaintenanceRow {
  id: string;
  created_by: string;
  name: string;
  description: string | null;
  scope: string;
  mode: MaintenanceMode;
  start_at: number | null;
  end_at: number | null;
  closed_at: number | null;
  created_at: number;
  updated_at: number;
}

export class SqliteMaintenanceRepository implements IMaintenanceRepository {
  constructor(
    private readonly db: SqliteDb,
    private readonly now: () => number = Date.now,
  ) {}

  async create(data: CreateMaintenanceWindowData): Promise<IMaintenanceWindow> {
    const now = this.now();
    const row = this.db.get<MaintenanceRow>(
      `INSERT INTO maintenance_windows (id, created_by, name, description, scope, mode, start_at, end_at, closed_at, created_at, updated_at)
       VALUES (:id, :createdBy, :name, :description, :scope, :mode, :startAt, :endAt, NULL, :now, :now)
       RETURNING *`,
      {
        id: newId(now),
        createdBy: requireId(data.createdBy, "createdBy"),
        name: data.name.trim(),
        description: data.description?.trim() ?? null,
        scope: toJson(cleanScope(data.scope)),
        mode: data.mode,
        startAt: toMs(data.startAt),
        endAt: toMs(data.endAt),
        now,
      },
    );
    return toDomain(row!);
  }

  async findAll(): Promise<IMaintenanceWindow[]> {
    return this.db.all<MaintenanceRow>("SELECT * FROM maintenance_windows ORDER BY created_at DESC, rowid DESC").map(toDomain);
  }

  async findActive(): Promise<IMaintenanceWindow[]> {
    return this.db
      .all<MaintenanceRow>(
        `SELECT * FROM maintenance_windows
         WHERE closed_at IS NULL
           AND ((mode = 'immediate' AND (end_at IS NULL OR end_at >= :now))
             OR (mode = 'scheduled' AND start_at <= :now AND end_at >= :now))
         ORDER BY rowid`,
        { now: this.now() },
      )
      .map(toDomain);
  }

  async findById(id: string): Promise<IMaintenanceWindow | null> {
    const key = normalizeId(id);
    if (!key) return null;
    const row = this.db.get<MaintenanceRow>("SELECT * FROM maintenance_windows WHERE id = ?", [key]);
    return row ? toDomain(row) : null;
  }

  async update(id: string, data: UpdateMaintenanceWindowData): Promise<IMaintenanceWindow | null> {
    const key = normalizeId(id);
    if (!key) return null;
    const values: Record<string, SqlValue | undefined> = {
      name: data.name?.trim(),
      description: data.description?.trim(),
      scope: data.scope ? toJson(cleanScope(data.scope)) : undefined,
      start_at: data.startAt === undefined ? undefined : toMs(data.startAt),
      end_at: data.endAt === undefined ? undefined : toMs(data.endAt),
      updated_at: this.now(),
    };
    const set = setClause(values);
    const row = this.db.get<MaintenanceRow>(`UPDATE maintenance_windows SET ${set.sql} WHERE id = ? RETURNING *`, [...set.params, key]);
    return row ? toDomain(row) : null;
  }

  async close(id: string): Promise<IMaintenanceWindow | null> {
    const key = normalizeId(id);
    if (!key) return null;
    const now = this.now();
    const row = this.db.get<MaintenanceRow>(
      "UPDATE maintenance_windows SET closed_at = ?, updated_at = ? WHERE id = ? RETURNING *",
      [now, now, key],
    );
    return row ? toDomain(row) : null;
  }

  async delete(id: string): Promise<boolean> {
    const key = normalizeId(id);
    if (!key) return false;
    return this.db.run("DELETE FROM maintenance_windows WHERE id = ?", [key]).changes > 0;
  }
}

function cleanScope(scope: IMaintenanceScope[]): IMaintenanceScope[] {
  return scope.map((s) => (s.value === undefined ? { type: s.type } : { type: s.type, value: s.value }));
}

function toDomain(row: MaintenanceRow): IMaintenanceWindow {
  return {
    id: row.id,
    createdBy: row.created_by,
    name: row.name,
    description: row.description ?? undefined,
    scope: fromJson<IMaintenanceScope[]>(row.scope, []),
    mode: row.mode,
    startAt: fromMs(row.start_at),
    endAt: fromMs(row.end_at),
    closedAt: fromMs(row.closed_at),
    createdAt: fromMsRequired(row.created_at),
    updatedAt: fromMsRequired(row.updated_at),
  };
}
