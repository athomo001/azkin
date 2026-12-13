// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  CreateMonitorData,
  IMonitorRepository,
  UpdateMonitorData,
} from "../../../../application/ports/repositories/monitor-repository";
import { IMonitor, IVisualMask } from "../../../../domain/entities/monitor";
import { PLAINTEXT_SECRETS, StoredSecrets } from "../../stored-secrets";
import { fromBool, fromJson, fromMs, fromMsRequired, toBool, toJson } from "../convert";
import { newId, normalizeId, requireId } from "../ids";
import { SqliteDb } from "../sqlite-db";

type SqlValue = string | number | null;

/**
 * Cómo se guarda cada campo editable del monitor. `text`/`int`/`real` pasan tal cual; `trim`
 * recorta como el `trim: true` del schema Mongo; `bool`, `json` y `date` usan las conversiones
 * comunes. Un campo ausente (undefined) no se escribe: en el alta queda el DEFAULT de la columna
 * (los mismos valores por defecto que tenía el schema Mongo) y en la edición queda como estaba.
 */
type FieldKind = "text" | "trim" | "int" | "real" | "bool" | "json" | "jsonArray" | "date";

const FIELDS: Record<string, { column: string; kind: FieldKind }> = {
  name: { column: "name", kind: "trim" },
  type: { column: "type", kind: "text" },
  target: { column: "target", kind: "trim" },
  port: { column: "port", kind: "int" },
  portProtocol: { column: "port_protocol", kind: "text" },
  interval: { column: "interval", kind: "int" },
  retries: { column: "retries", kind: "int" },
  retryInterval: { column: "retry_interval", kind: "int" },
  group: { column: '"group"', kind: "trim" },
  tags: { column: "tags", kind: "jsonArray" },
  isActive: { column: "is_active", kind: "bool" },
  pushToken: { column: "push_token", kind: "text" },
  keyword: { column: "keyword", kind: "text" },
  keywordMethod: { column: "keyword_method", kind: "text" },
  dnsResolver: { column: "dns_resolver", kind: "text" },
  dnsRecordType: { column: "dns_record_type", kind: "text" },
  snmpVersion: { column: "snmp_version", kind: "text" },
  snmpCommunity: { column: "snmp_community", kind: "text" },
  snmpPort: { column: "snmp_port", kind: "int" },
  snmpOid: { column: "snmp_oid", kind: "text" },
  snmpV3Username: { column: "snmp_v3_username", kind: "text" },
  snmpV3AuthProtocol: { column: "snmp_v3_auth_protocol", kind: "text" },
  snmpV3AuthKey: { column: "snmp_v3_auth_key", kind: "text" },
  snmpV3PrivProtocol: { column: "snmp_v3_priv_protocol", kind: "text" },
  snmpV3PrivKey: { column: "snmp_v3_priv_key", kind: "text" },
  headers: { column: "headers", kind: "json" },
  userAgent: { column: "user_agent", kind: "text" },
  ignoreTls: { column: "ignore_tls", kind: "bool" },
  skipCveAnalysis: { column: "skip_cve_analysis", kind: "bool" },
  sameHostAsAzkin: { column: "same_host_as_azkin", kind: "bool" },
  integrityEnabled: { column: "integrity_enabled", kind: "bool" },
  integrityProfile: { column: "integrity_profile", kind: "text" },
  integrityIgnoredCssSelectors: { column: "integrity_ignored_css_selectors", kind: "jsonArray" },
  integrityVisualMasks: { column: "integrity_visual_masks", kind: "jsonArray" },
  integrityAllowedScripts: { column: "integrity_allowed_scripts", kind: "jsonArray" },
  integrityThreshold: { column: "integrity_threshold", kind: "real" },
  lastOutageStartedAt: { column: "last_outage_started_at", kind: "date" },
  ongoingOutageStartedAt: { column: "ongoing_outage_started_at", kind: "date" },
  outageRecoveryUpSince: { column: "outage_recovery_up_since", kind: "date" },
  debugMode: { column: "debug_mode", kind: "bool" },
  debugUntil: { column: "debug_until", kind: "date" },
  debugStartedBy: { column: "debug_started_by", kind: "text" },
};

interface MonitorRow {
  id: string;
  user_id: string;
  name: string;
  type: IMonitor["type"];
  target: string | null;
  port: number | null;
  port_protocol: IMonitor["portProtocol"] | null;
  interval: number;
  retries: number;
  retry_interval: number;
  push_token: string | null;
  keyword: string | null;
  keyword_method: IMonitor["keywordMethod"] | null;
  dns_resolver: string | null;
  dns_record_type: IMonitor["dnsRecordType"] | null;
  snmp_version: IMonitor["snmpVersion"] | null;
  snmp_community: string | null;
  snmp_port: number | null;
  snmp_oid: string | null;
  snmp_v3_username: string | null;
  snmp_v3_auth_protocol: IMonitor["snmpV3AuthProtocol"] | null;
  snmp_v3_auth_key: string | null;
  snmp_v3_priv_protocol: IMonitor["snmpV3PrivProtocol"] | null;
  snmp_v3_priv_key: string | null;
  group: string | null;
  tags: string;
  is_active: number;
  notification_ids: string;
  headers: string;
  user_agent: string | null;
  ignore_tls: number;
  skip_cve_analysis: number;
  same_host_as_azkin: number;
  integrity_enabled: number;
  integrity_profile: IMonitor["integrityProfile"] | null;
  integrity_ignored_css_selectors: string;
  integrity_visual_masks: string;
  integrity_allowed_scripts: string;
  integrity_threshold: number | null;
  imported_from_federated_instance_id: string | null;
  last_outage_started_at: number | null;
  ongoing_outage_started_at: number | null;
  outage_recovery_up_since: number | null;
  debug_mode: number;
  debug_until: number | null;
  debug_started_by: string | null;
  created_at: number;
  updated_at: number;
}

export class SqliteMonitorRepository implements IMonitorRepository {
  constructor(
    private readonly db: SqliteDb,
    private readonly secrets: StoredSecrets = PLAINTEXT_SECRETS,
    private readonly now: () => number = Date.now,
  ) {}

  async create(data: CreateMonitorData): Promise<IMonitor> {
    const now = this.now();
    const values: Record<string, SqlValue> = {
      id: newId(now),
      user_id: requireId(data.userId, "userId"),
      is_active: 1,
      notification_ids: toJson(toIds(data.notificationIds ?? [])),
      imported_from_federated_instance_id: data.importedFromFederatedInstanceId
        ? requireId(data.importedFromFederatedInstanceId, "importedFromFederatedInstanceId")
        : null,
      created_at: now,
      updated_at: now,
      ...this.columnValues(data),
    };
    const columns = Object.keys(values);
    const row = this.db.get<MonitorRow>(
      `INSERT INTO monitors (${columns.join(", ")}) VALUES (${columns.map((_, i) => `?${i + 1}`).join(", ")}) RETURNING *`,
      Object.values(values),
    );
    return this.toDomain(row!);
  }

  async findAll(): Promise<IMonitor[]> {
    return this.db.all<MonitorRow>("SELECT * FROM monitors ORDER BY rowid").map((row) => this.toDomain(row));
  }

  async findById(id: string): Promise<IMonitor | null> {
    const key = normalizeId(id);
    if (!key) return null;
    const row = this.db.get<MonitorRow>("SELECT * FROM monitors WHERE id = ?", [key]);
    return row ? this.toDomain(row) : null;
  }

  async findByPushToken(pushToken: string): Promise<IMonitor | null> {
    if (!pushToken) return null;
    const row = this.db.get<MonitorRow>("SELECT * FROM monitors WHERE push_token = ? AND type = 'push' LIMIT 1", [pushToken]);
    return row ? this.toDomain(row) : null;
  }

  async findInDebug(): Promise<IMonitor[]> {
    return this.db.all<MonitorRow>("SELECT * FROM monitors WHERE debug_mode = 1 ORDER BY rowid").map((row) => this.toDomain(row));
  }

  async update(id: string, data: UpdateMonitorData): Promise<IMonitor | null> {
    const key = normalizeId(id);
    if (!key) return null;
    const values: Record<string, SqlValue> = { ...this.columnValues(data), updated_at: this.now() };
    if (data.notificationIds) values.notification_ids = toJson(toIds(data.notificationIds));
    const columns = Object.keys(values);
    const row = this.db.get<MonitorRow>(
      `UPDATE monitors SET ${columns.map((c, i) => `${c} = ?${i + 1}`).join(", ")} WHERE id = ?${columns.length + 1} RETURNING *`,
      [...Object.values(values), key],
    );
    return row ? this.toDomain(row) : null;
  }

  async delete(id: string): Promise<boolean> {
    const key = normalizeId(id);
    if (!key) return false;
    return this.db.run("DELETE FROM monitors WHERE id = ?", [key]).changes > 0;
  }

  async deleteMany(ids: string[]): Promise<number> {
    const valid = ids.map(normalizeId).filter((id): id is string => id !== null);
    if (valid.length === 0) return 0;
    return this.db.run("DELETE FROM monitors WHERE id IN (SELECT value FROM json_each(?))", [toJson(valid)]).changes;
  }

  async deleteAll(): Promise<number> {
    return this.db.run("DELETE FROM monitors").changes;
  }

  async findAllActive(): Promise<IMonitor[]> {
    return this.db.all<MonitorRow>("SELECT * FROM monitors WHERE is_active = 1 ORDER BY rowid").map((row) => this.toDomain(row));
  }

  async distinctTags(): Promise<string[]> {
    return this.db
      .all<{ tag: string }>("SELECT DISTINCT t.value AS tag FROM monitors m, json_each(m.tags) t ORDER BY tag")
      .map((r) => r.tag);
  }

  /**
   * Reasigna a `adminId` los monitores cuyo creador ya no existe (seeder del primer admin). No es
   * parte del puerto: solo lo usa el arranque.
   */
  async adoptOrphanMonitors(adminId: string): Promise<number> {
    const admin = requireId(adminId, "adminId");
    return this.db.run(
      "UPDATE monitors SET user_id = ?, updated_at = ? WHERE user_id NOT IN (SELECT id FROM users)",
      [admin, this.now()],
    ).changes;
  }

  /** Columnas para los campos presentes en `data`, con los campos SNMP sensibles y las cabeceras cifrados. */
  private columnValues(data: CreateMonitorData | UpdateMonitorData): Record<string, SqlValue> {
    const sealed: Record<string, unknown> = this.secrets.sealMonitorFields({ ...data } as Record<string, unknown>);
    if (data.headers) sealed.headers = this.secrets.sealHeaders(data.headers);
    const out: Record<string, SqlValue> = {};
    for (const [field, { column, kind }] of Object.entries(FIELDS)) {
      const value = sealed[field];
      if (value === undefined) continue;
      out[column] = toColumn(value, kind);
    }
    return out;
  }

  private toDomain(row: MonitorRow): IMonitor {
    const opened = this.secrets.openMonitorFields({
      snmpCommunity: row.snmp_community ?? undefined,
      snmpV3AuthKey: row.snmp_v3_auth_key ?? undefined,
      snmpV3PrivKey: row.snmp_v3_priv_key ?? undefined,
    });
    return {
      id: row.id,
      userId: row.user_id,
      name: row.name,
      type: row.type,
      target: row.target ?? (undefined as unknown as string),
      port: row.port ?? undefined,
      portProtocol: row.port_protocol ?? undefined,
      interval: row.interval,
      retries: row.retries,
      retryInterval: row.retry_interval,
      group: row.group,
      tags: fromJson<string[]>(row.tags, []),
      isActive: fromBool(row.is_active),
      notificationIds: fromJson<string[]>(row.notification_ids, []),
      headers: this.secrets.openHeaders(fromJson<Record<string, string>>(row.headers, {})),
      userAgent: row.user_agent ?? undefined,
      ignoreTls: fromBool(row.ignore_tls),
      skipCveAnalysis: fromBool(row.skip_cve_analysis),
      sameHostAsAzkin: fromBool(row.same_host_as_azkin),
      integrityEnabled: fromBool(row.integrity_enabled),
      integrityProfile: row.integrity_profile ?? undefined,
      integrityIgnoredCssSelectors: fromJson<string[]>(row.integrity_ignored_css_selectors, []),
      integrityVisualMasks: fromJson<IVisualMask[]>(row.integrity_visual_masks, []).map((m) => ({
        x: m.x,
        y: m.y,
        width: m.width,
        height: m.height,
      })),
      integrityAllowedScripts: fromJson<string[]>(row.integrity_allowed_scripts, []),
      integrityThreshold: row.integrity_threshold ?? undefined,
      pushToken: row.push_token ?? undefined,
      // null y no ausente, como en 1.x (Mongoose: default null): llega igual a exportaciones y respaldos.
      keyword: row.keyword,
      keywordMethod: row.keyword_method ?? undefined,
      dnsResolver: row.dns_resolver,
      dnsRecordType: row.dns_record_type ?? undefined,
      snmpVersion: row.snmp_version ?? undefined,
      snmpCommunity: opened.snmpCommunity,
      snmpPort: row.snmp_port ?? undefined,
      snmpOid: row.snmp_oid ?? undefined,
      snmpV3Username: row.snmp_v3_username ?? undefined,
      snmpV3AuthProtocol: row.snmp_v3_auth_protocol ?? undefined,
      snmpV3AuthKey: opened.snmpV3AuthKey,
      snmpV3PrivProtocol: row.snmp_v3_priv_protocol ?? undefined,
      snmpV3PrivKey: opened.snmpV3PrivKey,
      importedFromFederatedInstanceId: row.imported_from_federated_instance_id,
      lastOutageStartedAt: fromMs(row.last_outage_started_at),
      ongoingOutageStartedAt: fromMs(row.ongoing_outage_started_at),
      outageRecoveryUpSince: fromMs(row.outage_recovery_up_since),
      debugMode: fromBool(row.debug_mode),
      debugUntil: fromMs(row.debug_until),
      debugStartedBy: row.debug_started_by,
      createdAt: fromMsRequired(row.created_at),
      updatedAt: fromMsRequired(row.updated_at),
    };
  }
}

function toIds(ids: string[]): string[] {
  return ids.map((id) => requireId(id, "notificationId"));
}

function toColumn(value: unknown, kind: FieldKind): SqlValue {
  if (value === null) {
    // Las columnas booleanas y JSON son NOT NULL: null equivale a su valor vacío.
    if (kind === "bool") return 0;
    if (kind === "jsonArray") return "[]";
    if (kind === "json") return "{}";
    return null;
  }
  switch (kind) {
    case "trim":
      return String(value).trim();
    case "int":
    case "real":
      return Number(value);
    case "bool":
      return toBool(Boolean(value));
    case "json":
    case "jsonArray":
      return toJson(value);
    case "date":
      return parseDateColumn(value);
    default:
      return String(value);
  }
}

/**
 * Acepta tanto `Date` en memoria como cadenas ISO o milisegundos de un JSON deserializado
 * (p. ej. al importar respaldos 1.x/2.0 donde `lastOutageStartedAt` llega como string).
 */
function parseDateColumn(value: unknown): number | null {
  if (value instanceof Date) {
    const ms = value.getTime();
    if (Number.isNaN(ms)) throw new Error("Fecha inválida: no se puede guardar");
    return ms;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Fecha inválida: no se puede guardar");
    return Math.trunc(value);
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const ms = Date.parse(trimmed);
    if (Number.isNaN(ms)) throw new Error("Fecha inválida: no se puede guardar");
    return ms;
  }
  throw new Error("Fecha inválida: no se puede guardar");
}
