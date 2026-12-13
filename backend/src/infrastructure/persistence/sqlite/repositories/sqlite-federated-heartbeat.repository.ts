// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  CreateFederatedHeartbeatData,
  FederatedHeartbeatSummary,
  IFederatedHeartbeatRepository,
} from "../../../../application/ports/repositories/federated-heartbeat-repository";
import { fromMsRequired } from "../convert";
import { normalizeId, requireId } from "../ids";
import { SqliteDb } from "../sqlite-db";
import { seriesKeyFor } from "./series";

const DEFAULT_HISTORY_MS = 30 * 60 * 1000;

interface FederatedHeartbeatRow {
  ts: number;
  status: number;
  ping: number | null;
}

export class SqliteFederatedHeartbeatRepository implements IFederatedHeartbeatRepository {
  constructor(
    private readonly db: SqliteDb,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Un lote por sincronización, en una sola transacción. INSERT OR IGNORE: un heartbeat que el
   * par ya había mandado (mismo vínculo y timestamp) o con datos fuera de rango se descarta sin
   * frenar el resto del lote.
   */
  async insertMany(data: CreateFederatedHeartbeatData[]): Promise<void> {
    if (data.length === 0) return;
    this.db.transaction(() => {
      const keys = new Map<string, number>();
      for (const beat of data) {
        const linkId = requireId(beat.federatedMonitorLinkId, "federatedMonitorLinkId");
        let key = keys.get(linkId);
        if (key === undefined) {
          key = seriesKeyFor(this.db, "federated_link", linkId);
          keys.set(linkId, key);
        }
        this.db.run("INSERT OR IGNORE INTO federated_heartbeats (series_key, ts, status, ping) VALUES (?, ?, ?, ?)", [
          key,
          beat.timestamp.getTime(),
          beat.status,
          beat.ping === null || !Number.isFinite(beat.ping) ? null : Math.round(beat.ping),
        ]);
      }
    });
  }

  async findLatest(federatedMonitorLinkId: string): Promise<FederatedHeartbeatSummary | null> {
    const id = normalizeId(federatedMonitorLinkId);
    if (!id) return null;
    const row = this.db.get<FederatedHeartbeatRow>(
      `SELECT h.ts, h.status, h.ping FROM series s JOIN federated_heartbeats h ON h.series_key = s.key
       WHERE s.ref_id = ? ORDER BY h.ts DESC LIMIT 1`,
      [id],
    );
    return row ? toSummary(row) : null;
  }

  async findHistory(federatedMonitorLinkId: string, durationMs = DEFAULT_HISTORY_MS): Promise<FederatedHeartbeatSummary[]> {
    const id = normalizeId(federatedMonitorLinkId);
    if (!id) return [];
    return this.db
      .all<FederatedHeartbeatRow>(
        `SELECT h.ts, h.status, h.ping FROM series s JOIN federated_heartbeats h ON h.series_key = s.key
         WHERE s.ref_id = ? AND h.ts >= ? ORDER BY h.ts`,
        [id, this.now() - Math.max(0, durationMs)],
      )
      .map(toSummary);
  }
}

function toSummary(row: FederatedHeartbeatRow): FederatedHeartbeatSummary {
  return { timestamp: fromMsRequired(row.ts), status: row.status, ping: row.ping };
}
