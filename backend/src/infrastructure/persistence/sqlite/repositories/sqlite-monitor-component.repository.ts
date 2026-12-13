// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  ComponentChanges,
  IMonitorComponentRepository,
  MonitorComponentFilters,
  MonitorComponentPatch,
  NewMonitorComponent,
} from "../../../../application/ports/repositories/monitor-component-repository";
import {
  ComponentEvidence,
  ComponentKind,
  ComponentSource,
  ComponentStatus,
  IMonitorComponent,
  MATCHABLE_COMPONENT_STATUSES,
  VersionConfidence,
  VersionDrift,
  VersionHistoryEntry,
} from "../../../../domain/entities/monitor-component";
import { ConflictError } from "../../../../domain/errors/domain-error";
import { fromBool, fromJson, fromMs, fromMsRequired, toBool, toJson, toMs } from "../convert";
import { newId, normalizeId, requireId } from "../ids";
import { SqliteDb } from "../sqlite-db";
import { setClause, SqlValue } from "./update-set";

interface ComponentRow {
  id: string;
  monitor_id: string;
  kind: ComponentKind;
  name: string;
  vendor: string | null;
  product: string;
  version: string | null;
  version_confidence: VersionConfidence;
  cpe: string | null;
  status: ComponentStatus;
  source: ComponentSource;
  rule_id: string | null;
  detection_key: string | null;
  evidence: string;
  version_history: string;
  missed_runs: number;
  os_context: string | null;
  match_os: number;
  version_drift: string | null;
  inherit_from_monitor_id: string | null;
  cve_checked_cpe: string | null;
  first_seen_at: number;
  last_seen_at: number;
  confirmed_at: number | null;
  confirmed_by: string | null;
  created_at: number;
  updated_at: number;
}

interface StoredHistory {
  version: string | null;
  from: number;
  to: number;
}

interface StoredDrift {
  detectedVersion: string;
  detectedAt: number;
}

const COMPONENT_STATUSES: readonly ComponentStatus[] = ["auto", "suggested", "confirmed", "ignored", "gone"];

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && /UNIQUE constraint failed/i.test(error.message);
}

function duplicate(): ConflictError {
  return new ConflictError("El monitor ya tiene ese componente con la misma versión");
}

function historyToJson(history: VersionHistoryEntry[]): string {
  return toJson(history.map((h): StoredHistory => ({ version: h.version, from: h.from.getTime(), to: h.to.getTime() })));
}

function driftToJson(drift: VersionDrift | null): string | null {
  return drift ? toJson({ detectedVersion: drift.detectedVersion, detectedAt: drift.detectedAt.getTime() } satisfies StoredDrift) : null;
}

function toDomain(row: ComponentRow): IMonitorComponent {
  const drift = fromJson<StoredDrift | null>(row.version_drift, null);
  return {
    id: row.id,
    monitorId: row.monitor_id,
    kind: row.kind,
    name: row.name,
    vendor: row.vendor,
    product: row.product,
    version: row.version,
    versionConfidence: row.version_confidence,
    cpe: row.cpe,
    status: row.status,
    source: row.source,
    ruleId: row.rule_id,
    detectionKey: row.detection_key,
    evidence: fromJson<ComponentEvidence[]>(row.evidence, []),
    versionHistory: fromJson<StoredHistory[]>(row.version_history, []).map((h) => ({ version: h.version, from: new Date(h.from), to: new Date(h.to) })),
    missedRuns: row.missed_runs,
    osContext: row.os_context,
    matchOs: fromBool(row.match_os),
    versionDrift: drift ? { detectedVersion: drift.detectedVersion, detectedAt: new Date(drift.detectedAt) } : null,
    inheritFromMonitorId: row.inherit_from_monitor_id,
    cveCheckedCpe: row.cve_checked_cpe,
    firstSeenAt: fromMsRequired(row.first_seen_at),
    lastSeenAt: fromMsRequired(row.last_seen_at),
    confirmedAt: fromMs(row.confirmed_at),
    confirmedById: row.confirmed_by,
    createdAt: fromMsRequired(row.created_at),
    updatedAt: fromMsRequired(row.updated_at),
  };
}

/** Columnas de un parche; `undefined` = no tocar. */
function patchColumns(patch: MonitorComponentPatch): Record<string, SqlValue | undefined> {
  return {
    kind: patch.kind,
    name: patch.name,
    vendor: patch.vendor,
    product: patch.product,
    version: patch.version,
    version_confidence: patch.versionConfidence,
    cpe: patch.cpe,
    status: patch.status,
    source: patch.source,
    rule_id: patch.ruleId,
    detection_key: patch.detectionKey,
    evidence: patch.evidence === undefined ? undefined : toJson(patch.evidence),
    version_history: patch.versionHistory === undefined ? undefined : historyToJson(patch.versionHistory),
    missed_runs: patch.missedRuns,
    os_context: patch.osContext,
    match_os: patch.matchOs === undefined ? undefined : toBool(patch.matchOs),
    version_drift: patch.versionDrift === undefined ? undefined : driftToJson(patch.versionDrift),
    inherit_from_monitor_id: patch.inheritFromMonitorId === undefined ? undefined : patch.inheritFromMonitorId === null ? null : requireId(patch.inheritFromMonitorId, "inheritFromMonitorId"),
    cve_checked_cpe: patch.cveCheckedCpe,
    first_seen_at: patch.firstSeenAt === undefined ? undefined : toMs(patch.firstSeenAt),
    last_seen_at: patch.lastSeenAt === undefined ? undefined : toMs(patch.lastSeenAt),
    confirmed_at: patch.confirmedAt === undefined ? undefined : toMs(patch.confirmedAt),
    confirmed_by: patch.confirmedById === undefined ? undefined : patch.confirmedById === null ? null : requireId(patch.confirmedById, "confirmedById"),
  };
}

export class SqliteMonitorComponentRepository implements IMonitorComponentRepository {
  constructor(
    private readonly db: SqliteDb,
    private readonly now: () => number = Date.now,
  ) {}

  async findById(id: string): Promise<IMonitorComponent | null> {
    const key = normalizeId(id);
    if (!key) return null;
    const row = this.db.get<ComponentRow>("SELECT * FROM monitor_components WHERE id = ?", [key]);
    return row ? toDomain(row) : null;
  }

  async findByMonitor(monitorId: string): Promise<IMonitorComponent[]> {
    return this.find({ monitorIds: [monitorId] });
  }

  async find(filters: MonitorComponentFilters = {}): Promise<IMonitorComponent[]> {
    const where: string[] = [];
    const params: SqlValue[] = [];
    if (filters.monitorIds) {
      const ids = filters.monitorIds.map(normalizeId).filter((id): id is string => id !== null);
      if (ids.length === 0) return [];
      where.push(`monitor_id IN (${ids.map(() => "?").join(", ")})`);
      params.push(...ids);
    }
    if (filters.statuses?.length) {
      where.push(`status IN (${filters.statuses.map(() => "?").join(", ")})`);
      params.push(...filters.statuses);
    }
    if (filters.kinds?.length) {
      where.push(`kind IN (${filters.kinds.map(() => "?").join(", ")})`);
      params.push(...filters.kinds);
    }
    const q = filters.q?.trim();
    if (q) {
      const like = `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
      where.push("(name LIKE ? ESCAPE '\\' OR ifnull(vendor, '') LIKE ? ESCAPE '\\' OR product LIKE ? ESCAPE '\\' OR ifnull(version, '') LIKE ? ESCAPE '\\')");
      params.push(like, like, like, like);
    }
    const sql = `SELECT * FROM monitor_components ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY monitor_id, kind, name, version`;
    return this.db.all<ComponentRow>(sql, params).map(toDomain);
  }

  async resetCveChecksByMonitor(monitorId: string): Promise<number> {
    const key = normalizeId(monitorId);
    if (!key) return 0;
    return this.db.run("UPDATE monitor_components SET cve_checked_cpe = NULL, updated_at = ? WHERE monitor_id = ?", [this.now(), key]).changes;
  }

  async findMatchable(): Promise<IMonitorComponent[]> {
    const sql = `SELECT c.* FROM monitor_components c
      JOIN monitors m ON m.id = c.monitor_id
      WHERE c.status IN (${MATCHABLE_COMPONENT_STATUSES.map(() => "?").join(", ")})
        AND m.skip_cve_analysis = 0
      ORDER BY c.monitor_id, c.kind, c.name, c.version`;
    return this.db.all<ComponentRow>(sql, [...MATCHABLE_COMPONENT_STATUSES]).map(toDomain);
  }

  async create(data: NewMonitorComponent): Promise<IMonitorComponent> {
    try {
      return toDomain(this.insert(data));
    } catch (error) {
      if (isUniqueViolation(error)) throw duplicate();
      throw error;
    }
  }

  async update(id: string, patch: MonitorComponentPatch): Promise<IMonitorComponent | null> {
    const key = normalizeId(id);
    if (!key) return null;
    const set = setClause({ ...patchColumns(patch), updated_at: this.now() });
    try {
      const row = this.db.get<ComponentRow>(`UPDATE monitor_components SET ${set.sql} WHERE id = ? RETURNING *`, [...set.params, key]);
      return row ? toDomain(row) : null;
    } catch (error) {
      if (isUniqueViolation(error)) throw duplicate();
      throw error;
    }
  }

  async delete(id: string): Promise<boolean> {
    const key = normalizeId(id);
    if (!key) return false;
    return this.db.run("DELETE FROM monitor_components WHERE id = ?", [key]).changes > 0;
  }

  async applyChanges(changes: ComponentChanges): Promise<void> {
    this.db.transaction(() => {
      // Primero las actualizaciones: un cambio de versión libera la clave única que puede ocupar un alta.
      for (const { id, patch } of changes.updates) {
        const set = setClause({ ...patchColumns(patch), updated_at: this.now() });
        this.db.run(`UPDATE monitor_components SET ${set.sql} WHERE id = ?`, [...set.params, requireId(id)]);
      }
      for (const data of changes.inserts) this.insert(data);
    });
  }

  async countByStatus(): Promise<Record<ComponentStatus, number>> {
    const counts = Object.fromEntries(COMPONENT_STATUSES.map((s) => [s, 0])) as Record<ComponentStatus, number>;
    const sql = `SELECT c.status, count(*) AS n FROM monitor_components c
      JOIN monitors m ON m.id = c.monitor_id AND m.skip_cve_analysis = 0
      GROUP BY c.status`;
    for (const row of this.db.all<{ status: ComponentStatus; n: number }>(sql)) {
      counts[row.status] = row.n;
    }
    return counts;
  }

  private insert(data: NewMonitorComponent): ComponentRow {
    const now = this.now();
    return this.db.get<ComponentRow>(
      `INSERT INTO monitor_components (id, monitor_id, kind, name, vendor, product, version, version_confidence, cpe, status, source,
         rule_id, detection_key, evidence, version_history, missed_runs, os_context, match_os, version_drift, inherit_from_monitor_id,
         first_seen_at, last_seen_at, confirmed_at, confirmed_by, created_at, updated_at)
       VALUES (:id, :monitorId, :kind, :name, :vendor, :product, :version, :versionConfidence, :cpe, :status, :source,
         :ruleId, :detectionKey, :evidence, :versionHistory, :missedRuns, :osContext, :matchOs, :versionDrift, :inheritFrom,
         :firstSeenAt, :lastSeenAt, :confirmedAt, :confirmedBy, :now, :now)
       RETURNING *`,
      {
        id: newId(now),
        monitorId: requireId(data.monitorId, "monitorId"),
        kind: data.kind,
        name: data.name,
        vendor: data.vendor,
        product: data.product,
        version: data.version,
        versionConfidence: data.versionConfidence,
        cpe: data.cpe,
        status: data.status,
        source: data.source,
        ruleId: data.ruleId,
        detectionKey: data.detectionKey,
        evidence: toJson(data.evidence),
        versionHistory: historyToJson(data.versionHistory ?? []),
        missedRuns: data.missedRuns ?? 0,
        osContext: data.osContext,
        matchOs: toBool(data.matchOs),
        versionDrift: driftToJson(data.versionDrift ?? null),
        inheritFrom: data.inheritFromMonitorId ? requireId(data.inheritFromMonitorId, "inheritFromMonitorId") : null,
        firstSeenAt: data.firstSeenAt.getTime(),
        lastSeenAt: data.lastSeenAt.getTime(),
        confirmedAt: toMs(data.confirmedAt ?? null),
        confirmedBy: data.confirmedById ? requireId(data.confirmedById, "confirmedById") : null,
        now,
      },
    )!;
  }
}
