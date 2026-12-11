// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  CreateNotificationData,
  INotificationRepository,
  UpdateNotificationData,
} from "../../../../application/ports/repositories/notification-repository";
import { INotification, INotificationTemplate, NotificationType } from "../../../../domain/entities/notification";
import { AlertEventType } from "../../../../domain/value-objects/alert-event-type";
import { PLAINTEXT_SECRETS, StoredSecrets } from "../../stored-secrets";
import { fromBool, fromJson, fromMsRequired, toBool, toJson } from "../convert";
import { newId, normalizeId, requireId } from "../ids";
import { SqliteDb, type SqlParams } from "../sqlite-db";

interface NotificationRow {
  id: string;
  user_id: string;
  name: string;
  type: NotificationType;
  config: string;
  is_active: number;
  events: string;
  templates: string;
  created_at: number;
  updated_at: number;
}

/**
 * Canales de alerta. Los secretos de `config` (webhooks, tokens, contraseña SMTP) se sellan al
 * guardar y se abren al leer, igual que en 1.x.
 */
export class SqliteNotificationRepository implements INotificationRepository {
  constructor(
    private readonly db: SqliteDb,
    private readonly secrets: StoredSecrets = PLAINTEXT_SECRETS,
    private readonly now: () => number = Date.now,
  ) {}

  async create(data: CreateNotificationData): Promise<INotification> {
    const now = this.now();
    const row = this.db.get<NotificationRow>(
      `INSERT INTO notifications (id, user_id, name, type, config, is_active, events, templates, created_at, updated_at)
       VALUES (:id, :userId, :name, :type, :config, :isActive, :events, :templates, :now, :now)
       RETURNING *`,
      {
        id: newId(now),
        userId: requireId(data.userId, "userId"),
        name: data.name.trim(),
        type: data.type,
        config: toJson(this.secrets.sealNotificationConfig(data.config)),
        isActive: toBool(data.isActive ?? true),
        events: toJson(data.events ?? "all"),
        templates: toJson(data.templates ?? {}),
        now,
      },
    );
    return this.toDomain(row!);
  }

  async findAll(): Promise<INotification[]> {
    return this.db.all<NotificationRow>("SELECT * FROM notifications ORDER BY rowid").map((row) => this.toDomain(row));
  }

  async findById(id: string): Promise<INotification | null> {
    const key = normalizeId(id);
    if (!key) return null;
    const row = this.db.get<NotificationRow>("SELECT * FROM notifications WHERE id = ?", [key]);
    return row ? this.toDomain(row) : null;
  }

  /** Solo cambia los campos presentes en `data`; los ausentes quedan como estaban. */
  async update(id: string, data: UpdateNotificationData): Promise<INotification | null> {
    const key = normalizeId(id);
    if (!key) return null;

    const sets = ["updated_at = :now"];
    const params: Record<string, string | number> = { id: key, now: this.now() };
    if (data.name !== undefined) {
      sets.push("name = :name");
      params.name = data.name.trim();
    }
    if (data.config !== undefined) {
      sets.push("config = :config");
      params.config = toJson(this.secrets.sealNotificationConfig(data.config));
    }
    if (data.isActive !== undefined) {
      sets.push("is_active = :isActive");
      params.isActive = toBool(data.isActive);
    }
    if (data.events !== undefined) {
      sets.push("events = :events");
      params.events = toJson(data.events);
    }
    if (data.templates !== undefined) {
      sets.push("templates = :templates");
      params.templates = toJson(data.templates);
    }

    const row = this.db.get<NotificationRow>(`UPDATE notifications SET ${sets.join(", ")} WHERE id = :id RETURNING *`, params as SqlParams);
    return row ? this.toDomain(row) : null;
  }

  async delete(id: string): Promise<boolean> {
    const key = normalizeId(id);
    if (!key) return false;
    return this.db.run("DELETE FROM notifications WHERE id = ?", [key]).changes > 0;
  }

  async deleteAll(): Promise<number> {
    return this.db.run("DELETE FROM notifications").changes;
  }

  private toDomain(row: NotificationRow): INotification {
    return {
      id: row.id,
      userId: row.user_id,
      name: row.name,
      type: row.type,
      config: this.secrets.openNotificationConfig(fromJson<Record<string, unknown>>(row.config, {})),
      isActive: fromBool(row.is_active),
      events: fromJson<AlertEventType[] | "all">(row.events, "all"),
      templates: fromJson<Partial<Record<AlertEventType, INotificationTemplate>>>(row.templates, {}),
      createdAt: fromMsRequired(row.created_at),
      updatedAt: fromMsRequired(row.updated_at),
    };
  }
}
