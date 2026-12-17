// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { FingerprintRunRecord, IMonitorFingerprintRepository } from "../../../../application/ports/repositories/monitor-fingerprint-repository";
import { FINGERPRINTABLE_MONITOR_TYPES, IMonitorFingerprint } from "../../../../domain/entities/monitor-fingerprint";
import { fromMs, fromMsRequired } from "../convert";
import { normalizeId, requireId } from "../ids";
import { SqliteDb } from "../sqlite-db";

const MAX_ERROR_LENGTH = 500;
const TYPES_SQL = FINGERPRINTABLE_MONITOR_TYPES.map((t) => `'${t}'`).join(", ");

interface FingerprintRow {
  monitor_id: string;
  next_run_at: number;
  last_run_at: number | null;
  last_duration_ms: number | null;
  last_error: string | null;
  requests_made: number;
  last_platform: string | null;
}

function toDomain(row: FingerprintRow): IMonitorFingerprint {
  return {
    monitorId: row.monitor_id,
    nextRunAt: fromMsRequired(row.next_run_at),
    lastRunAt: fromMs(row.last_run_at),
    lastDurationMs: row.last_duration_ms,
    lastError: row.last_error,
    requestsMade: row.requests_made,
    lastPlatform: row.last_platform ?? null,
  };
}

export class SqliteMonitorFingerprintRepository implements IMonitorFingerprintRepository {
  constructor(
    private readonly db: SqliteDb,
    private readonly now: () => number = Date.now,
  ) {}

  async get(monitorId: string): Promise<IMonitorFingerprint | null> {
    const key = normalizeId(monitorId);
    if (!key) return null;
    const row = this.db.get<FingerprintRow>("SELECT * FROM monitor_fingerprints WHERE monitor_id = ?", [key]);
    return row ? toDomain(row) : null;
  }

  async findAll(): Promise<IMonitorFingerprint[]> {
    return this.db.all<FingerprintRow>("SELECT * FROM monitor_fingerprints ORDER BY next_run_at").map(toDomain);
  }

  async ensure(monitorId: string, nextRunAt: Date): Promise<void> {
    this.db.run(
      "INSERT INTO monitor_fingerprints (monitor_id, next_run_at, updated_at) VALUES (?, ?, ?) ON CONFLICT (monitor_id) DO NOTHING",
      [requireId(monitorId, "monitorId"), nextRunAt.getTime(), this.now()],
    );
  }

  async claimDue(now: Date, intervalMs: number, limit: number): Promise<string[]> {
    if (intervalMs <= 0 || limit <= 0) return [];
    const at = now.getTime();
    // El siguiente turno es el primer múltiplo del intervalo después de `now`, contado desde el
    // turno vencido: así cada monitor conserva su desfase dentro del intervalo (§3.0), aunque el
    // backend haya estado apagado varios turnos.
    const rows = this.db.all<{ monitor_id: string }>(
      `UPDATE monitor_fingerprints
          SET next_run_at = next_run_at + :interval * (CAST((:now - next_run_at) / :interval AS INTEGER) + 1),
              updated_at = :now
        WHERE monitor_id IN (
          SELECT f.monitor_id FROM monitor_fingerprints f JOIN monitors m ON m.id = f.monitor_id
           WHERE f.next_run_at <= :now AND m.is_active = 1 AND m.skip_cve_analysis = 0 AND m.type IN (${TYPES_SQL})
           ORDER BY f.next_run_at LIMIT :limit)
          AND next_run_at <= :now
        RETURNING monitor_id`,
      { now: at, interval: Math.floor(intervalMs), limit },
    );
    return rows.map((r) => r.monitor_id);
  }

  async recordRun(monitorId: string, record: FingerprintRunRecord): Promise<void> {
    this.db.run(
      `UPDATE monitor_fingerprints SET last_run_at = ?, last_duration_ms = ?, last_error = ?, requests_made = ?, last_platform = ?, updated_at = ?
        WHERE monitor_id = ?`,
      [
        record.ranAt.getTime(),
        Math.max(0, Math.round(record.durationMs)),
        record.error ? record.error.slice(0, MAX_ERROR_LENGTH) : null,
        Math.max(0, record.requestsMade),
        record.platform ?? null,
        this.now(),
        requireId(monitorId, "monitorId"),
      ],
    );
  }

  async setNextRunAt(monitorId: string, nextRunAt: Date): Promise<void> {
    this.db.run(
      `INSERT INTO monitor_fingerprints (monitor_id, next_run_at, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (monitor_id) DO UPDATE SET next_run_at = excluded.next_run_at, updated_at = excluded.updated_at`,
      [requireId(monitorId, "monitorId"), nextRunAt.getTime(), this.now()],
    );
  }

  async setAllNextRunAt(at: Date): Promise<number> {
    return this.db.run("UPDATE monitor_fingerprints SET next_run_at = ?, updated_at = ?", [at.getTime(), this.now()]).changes;
  }

  async reschedule(compute: (monitorId: string) => Date): Promise<number> {
    return this.db.transaction(() => {
      let changed = 0;
      for (const { monitor_id } of this.db.all<{ monitor_id: string }>("SELECT monitor_id FROM monitor_fingerprints")) {
        changed += this.db.run("UPDATE monitor_fingerprints SET next_run_at = ?, updated_at = ? WHERE monitor_id = ?", [
          compute(monitor_id).getTime(),
          this.now(),
          monitor_id,
        ]).changes;
      }
      return changed;
    });
  }

  async pruneNonFingerprintable(): Promise<number> {
    return this.db.run(
      `DELETE FROM monitor_fingerprints WHERE monitor_id IN (SELECT id FROM monitors WHERE type NOT IN (${TYPES_SQL}) OR skip_cve_analysis = 1)`,
    ).changes;
  }

  async deleteByMonitor(monitorId: string): Promise<void> {
    this.db.run("DELETE FROM monitor_fingerprints WHERE monitor_id = ?", [requireId(monitorId, "monitorId")]);
  }
}
