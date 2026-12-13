// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  IAuditLogRepository,
  IIncidentAlertLookup,
  RecordAuditLogData,
} from "../../../../application/ports/repositories/audit-log-repository";
import { IAuditLog } from "../../../../domain/entities/audit-log";
import { AlertEventType } from "../../../../domain/value-objects/alert-event-type";
import { fromJson, fromMsRequired, toJson } from "../convert";
import { newId, normalizeId, requireId } from "../ids";
import { PURGE_BATCH_SIZE } from "../maintenance";
import { SqliteDb } from "../sqlite-db";

const DEFAULT_LIMIT = 50;

interface AuditLogRow {
  id: string;
  actor_id: string | null;
  action: string;
  target_type: string;
  metadata: string;
  created_at: number;
  /** IDs de destino en orden, agregados desde audit_log_targets como arreglo JSON. */
  target_ids: string;
}

/** Columnas de audit_logs más sus targetIds, en el orden en que se registraron. */
const SELECT_WITH_TARGETS = `
  SELECT l.id, l.actor_id, l.action, l.target_type, l.metadata, l.created_at,
         COALESCE((SELECT json_group_array(t.target_id) FROM (
           SELECT target_id FROM audit_log_targets WHERE audit_log_id = l.id ORDER BY position
         ) t), '[]') AS target_ids
  FROM audit_logs l`;

const yieldToEventLoop = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

export class SqliteAuditLogRepository implements IAuditLogRepository, IIncidentAlertLookup {
  constructor(
    private readonly db: SqliteDb,
    private readonly now: () => number = Date.now,
  ) {}

  async record(data: RecordAuditLogData): Promise<IAuditLog> {
    const now = this.now();
    const id = newId(now);
    const targetIds = data.targetIds ?? [];
    const metadata = data.metadata ?? {};
    this.db.transaction(() => {
      this.db.run(
        "INSERT INTO audit_logs (id, actor_id, action, target_type, metadata, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        [id, data.actorId ? requireId(data.actorId, "actorId") : null, data.action, data.targetType, toJson(metadata), now],
      );
      targetIds.forEach((targetId, position) => {
        this.db.run("INSERT INTO audit_log_targets (audit_log_id, position, target_id) VALUES (?, ?, ?)", [id, position, targetId]);
      });
    });
    return this.findById(id)!;
  }

  async listRecent(actorId: string, limit = DEFAULT_LIMIT): Promise<IAuditLog[]> {
    const actor = normalizeId(actorId);
    if (!actor) return [];
    return this.db
      .all<AuditLogRow>(`${SELECT_WITH_TARGETS} WHERE l.actor_id = ? ORDER BY l.created_at DESC, l.rowid DESC LIMIT ?`, [actor, limit])
      .map(toDomain);
  }

  async listAll(limit = DEFAULT_LIMIT): Promise<IAuditLog[]> {
    return this.db.all<AuditLogRow>(`${SELECT_WITH_TARGETS} ORDER BY l.created_at DESC, l.rowid DESC LIMIT ?`, [limit]).map(toDomain);
  }

  async findLastIncidentAlert(monitorId: string, notificationId: string): Promise<AlertEventType | null> {
    // metadata_monitor_id es una columna generada e indexada sobre metadata.monitorId.
    const row = this.db.get<{ alert_event: AlertEventType }>(
      `SELECT json_extract(l.metadata, '$.alertEvent') AS alert_event
       FROM audit_logs l
       WHERE l.metadata_monitor_id = :monitorId
         AND l.target_type = 'notification'
         AND json_extract(l.metadata, '$.alertEvent') IN ('DOWN', 'DEGRADED', 'RECOVERED')
         AND EXISTS (SELECT 1 FROM audit_log_targets t WHERE t.audit_log_id = l.id AND t.target_id = :notificationId)
       ORDER BY l.created_at DESC, l.rowid DESC
       LIMIT 1`,
      { monitorId, notificationId },
    );
    return row?.alert_event ?? null;
  }

  async deleteAll(): Promise<number> {
    return this.db.run("DELETE FROM audit_logs").changes;
  }

  async deleteOlderThan(cutoff: Date): Promise<number> {
    // Por tandas: la retención puede alcanzar muchas filas de golpe (los targets se borran en
    // cascada por la FK).
    const sql = "DELETE FROM audit_logs WHERE rowid IN (SELECT rowid FROM audit_logs WHERE created_at < ? LIMIT ?)";
    let total = 0;
    for (;;) {
      const { changes } = this.db.run(sql, [cutoff.getTime(), PURGE_BATCH_SIZE]);
      total += changes;
      if (changes < PURGE_BATCH_SIZE) return total;
      await yieldToEventLoop();
    }
  }

  private findById(id: string): IAuditLog | null {
    const row = this.db.get<AuditLogRow>(`${SELECT_WITH_TARGETS} WHERE l.id = ?`, [id]);
    return row ? toDomain(row) : null;
  }
}

function toDomain(row: AuditLogRow): IAuditLog {
  return {
    id: row.id,
    actorId: row.actor_id,
    action: row.action,
    targetType: row.target_type,
    targetIds: fromJson<string[]>(row.target_ids, []),
    metadata: fromJson<Record<string, unknown>>(row.metadata, {}),
    createdAt: fromMsRequired(row.created_at),
  };
}
