// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { idTimestamp, isValidId } from "../../infrastructure/persistence/sqlite/ids";
import { MongoDoc } from "./mongo-source";

/**
 * Conversión de documentos de MongoDB 1.x a filas de SQLite (spec 10 §5.2, paso 5):
 * ObjectId → hex en minúsculas; Date → ms; Map/Mixed → JSON; ausentes → el DEFAULT de la columna
 * (que replica el default del schema Mongoose); campos cifrados → copiados tal cual, sin descifrar.
 *
 * Una clave con valor `undefined` en la fila no se inserta: la columna toma su DEFAULT.
 */
export type SqlValue = string | number | null;
export type Row = Record<string, SqlValue | undefined>;

/** Error de datos de origen que impide migrar: se informa con la colección y el `_id`. */
export class SourceDataError extends Error {
  constructor(collection: string, docId: unknown, message: string) {
    super(`${collection} ${formatId(docId)}: ${message}`);
    this.name = "SourceDataError";
  }
}

function formatId(value: unknown): string {
  return hex(value) ?? String(value);
}

// ── Valores ────────────────────────────────────────────────────────────────────────────────

/** ObjectId (o su texto) → 24 hex en minúsculas; cualquier otra cosa → null. */
export function hex(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return isValidId(value) ? value.toLowerCase() : null;
  if (typeof value === "object" && typeof (value as { toHexString?: unknown }).toHexString === "function") {
    const text = (value as { toHexString(): string }).toHexString();
    return isValidId(text) ? text.toLowerCase() : null;
  }
  return null;
}

export function requireHex(value: unknown, collection: string, docId: unknown, field: string): string {
  const out = hex(value);
  if (!out) throw new SourceDataError(collection, docId, `${field} no es un ObjectId válido (${String(value)})`);
  return out;
}

/** Date (o número/texto de fecha) → ms; ausente o inválido → null. */
export function ms(value: unknown): number | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
  if (typeof value === "number") return Number.isFinite(value) ? Math.trunc(value) : null;
  if (typeof value === "string" && value !== "") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

/** Columnas INTEGER de una tabla STRICT: redondea (los números de Mongo pueden ser double). */
export function int(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null;
}

export function real(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function str(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return typeof value === "string" ? value : String(value);
}

/** Booleano 0/1; ausente o null → `fallback` (el default del schema). */
export function bool(value: unknown, fallback: boolean): number {
  if (value === null || value === undefined) return fallback ? 1 : 0;
  return value ? 1 : 0;
}

/** JSON de un valor Mixed/Map/arreglo. ObjectId y Date se serializan con su `toJSON` (hex / ISO). */
export function json(value: unknown, fallback: unknown): string {
  return JSON.stringify(value === null || value === undefined ? fallback : value);
}

/** `undefined` si el campo no viene (la columna toma su DEFAULT); si viene, el valor convertido. */
function opt<T>(doc: MongoDoc, field: string, convert: (value: unknown) => T): T | undefined {
  return doc[field] === undefined ? undefined : convert(doc[field]);
}

/** Fecha de alta: `createdAt`, o la que lleva el propio ObjectId (documentos sin timestamps). */
function createdAt(doc: MongoDoc, id: string): number {
  return ms(doc.createdAt) ?? idTimestamp(id).getTime();
}

function trimmed(value: unknown): string | null {
  const text = str(value);
  return text === null ? null : text.trim();
}

/** Subdocumentos `{type, value}` sin el `_id` que Mongoose les agregaba. */
function scopeList(value: unknown): { type: unknown; value?: unknown }[] {
  if (!Array.isArray(value)) return [];
  return value.map((item: Record<string, unknown>) =>
    item.value === undefined || item.value === null ? { type: item.type } : { type: item.type, value: item.value },
  );
}

// ── Colecciones ────────────────────────────────────────────────────────────────────────────

export function userRow(doc: MongoDoc): Row {
  const id = requireHex(doc._id, "users", doc._id, "_id");
  const role = doc.role === "viewer" ? "viewer" : "admin";
  const adminId = hex(doc.adminId);
  if (role === "viewer" && !adminId) throw new SourceDataError("users", doc._id, "viewer sin adminId");
  const prefs = (doc.preferences ?? {}) as Record<string, unknown>;
  // Se conservan solo las claves presentes: `themeMode` ausente + `nyanCatMode: true` se sigue
  // leyendo como el modo "nyancat" (compatibilidad de spec/07).
  const preferences: Record<string, unknown> = {};
  if (prefs.nyanCatMode !== undefined) preferences.nyanCatMode = prefs.nyanCatMode;
  if (prefs.themeMode !== undefined) preferences.themeMode = prefs.themeMode;
  if (Object.keys(preferences).length === 0) preferences.themeMode = null;
  const created = createdAt(doc, id);
  const email = trimmed(doc.email);
  const username = trimmed(doc.username);
  return {
    id,
    email: email ? email.toLowerCase() : null,
    username: username || null,
    password_hash: str(doc.passwordHash) ?? "",
    role,
    admin_id: adminId,
    permissions: json(scopeList(doc.permissions), []),
    is_tv_session_enabled: bool(doc.isTvSessionEnabled, false),
    reset_password_token_hash: str(doc.resetPasswordTokenHash),
    reset_password_expires_at: ms(doc.resetPasswordExpiresAt),
    is_blocked: bool(doc.isBlocked, false),
    token_version: int(doc.tokenVersion) ?? 0,
    preferences: json(preferences, { themeMode: null }),
    created_at: created,
    updated_at: ms(doc.updatedAt) ?? created,
  };
}

export function apiKeyRow(doc: MongoDoc): Row {
  const id = requireHex(doc._id, "apikeys", doc._id, "_id");
  return {
    id,
    admin_id: requireHex(doc.adminId, "apikeys", doc._id, "adminId"),
    name: str(doc.name) ?? "",
    key_hash: str(doc.keyHash) ?? "",
    key_prefix: str(doc.keyPrefix) ?? "",
    scopes: opt(doc, "scopes", (v) => json(v, ["read"])),
    last_used_at: ms(doc.lastUsedAt),
    revoked_at: ms(doc.revokedAt),
    created_at: createdAt(doc, id),
  };
}

export function notificationRow(doc: MongoDoc): Row {
  const id = requireHex(doc._id, "notifications", doc._id, "_id");
  const created = createdAt(doc, id);
  return {
    id,
    user_id: requireHex(doc.userId, "notifications", doc._id, "userId"),
    name: trimmed(doc.name) ?? "",
    type: str(doc.type),
    config: json(doc.config, {}),
    is_active: bool(doc.isActive, true),
    events: json(doc.events, "all"),
    templates: json(doc.templates, {}),
    created_at: created,
    updated_at: ms(doc.updatedAt) ?? created,
  };
}

export function monitorRow(doc: MongoDoc): Row {
  const id = requireHex(doc._id, "monitors", doc._id, "_id");
  const created = createdAt(doc, id);
  const masks = Array.isArray(doc.integrityVisualMasks)
    ? doc.integrityVisualMasks.map((m: Record<string, unknown>) => ({ x: m.x, y: m.y, width: m.width, height: m.height }))
    : [];
  const notificationIds = Array.isArray(doc.notificationIds)
    ? doc.notificationIds.map((n) => requireHex(n, "monitors", doc._id, "notificationIds"))
    : [];
  return {
    id,
    user_id: requireHex(doc.userId, "monitors", doc._id, "userId"),
    name: trimmed(doc.name) ?? "",
    type: str(doc.type),
    target: trimmed(doc.target),
    port: int(doc.port),
    port_protocol: opt(doc, "portProtocol", str),
    interval: opt(doc, "interval", int) ?? undefined,
    retries: opt(doc, "retries", int) ?? undefined,
    retry_interval: opt(doc, "retryInterval", int) ?? undefined,
    push_token: str(doc.pushToken),
    keyword: str(doc.keyword),
    keyword_method: opt(doc, "keywordMethod", str),
    dns_resolver: str(doc.dnsResolver),
    dns_record_type: opt(doc, "dnsRecordType", str),
    snmp_version: opt(doc, "snmpVersion", str),
    // Credenciales SNMP: tal cual (cifradas o no), sin descifrar.
    snmp_community: opt(doc, "snmpCommunity", str),
    snmp_port: opt(doc, "snmpPort", int),
    snmp_oid: opt(doc, "snmpOid", str),
    snmp_v3_username: opt(doc, "snmpV3Username", str),
    snmp_v3_auth_protocol: opt(doc, "snmpV3AuthProtocol", str),
    snmp_v3_auth_key: opt(doc, "snmpV3AuthKey", str),
    snmp_v3_priv_protocol: opt(doc, "snmpV3PrivProtocol", str),
    snmp_v3_priv_key: opt(doc, "snmpV3PrivKey", str),
    group: trimmed(doc.group),
    tags: json(doc.tags, []),
    is_active: bool(doc.isActive, true),
    notification_ids: json(notificationIds, []),
    headers: json(doc.headers, {}),
    user_agent: opt(doc, "userAgent", str),
    ignore_tls: bool(doc.ignoreTls, false),
    same_host_as_azkin: bool(doc.sameHostAsAzkin, false),
    integrity_enabled: bool(doc.integrityEnabled, false),
    integrity_profile: opt(doc, "integrityProfile", str),
    integrity_ignored_css_selectors: json(doc.integrityIgnoredCssSelectors, []),
    integrity_visual_masks: json(masks, []),
    integrity_allowed_scripts: json(doc.integrityAllowedScripts, []),
    integrity_threshold: opt(doc, "integrityThreshold", real),
    imported_from_federated_instance_id: hex(doc.importedFromFederatedInstanceId),
    last_outage_started_at: ms(doc.lastOutageStartedAt),
    ongoing_outage_started_at: ms(doc.ongoingOutageStartedAt),
    outage_recovery_up_since: ms(doc.outageRecoveryUpSince),
    debug_mode: bool(doc.debugMode, false),
    debug_until: ms(doc.debugUntil),
    debug_started_by: str(doc.debugStartedBy),
    created_at: created,
    updated_at: ms(doc.updatedAt) ?? created,
  };
}

export function maintenanceWindowRow(doc: MongoDoc): Row {
  const id = requireHex(doc._id, "maintenancewindows", doc._id, "_id");
  const created = createdAt(doc, id);
  return {
    id,
    created_by: requireHex(doc.createdBy, "maintenancewindows", doc._id, "createdBy"),
    name: trimmed(doc.name) ?? "",
    description: trimmed(doc.description),
    scope: json(scopeList(doc.scope), []),
    mode: str(doc.mode),
    start_at: ms(doc.startAt),
    end_at: ms(doc.endAt),
    closed_at: ms(doc.closedAt),
    created_at: created,
    updated_at: ms(doc.updatedAt) ?? created,
  };
}

export function reportDefinitionRow(doc: MongoDoc): Row {
  const id = requireHex(doc._id, "reportdefinitions", doc._id, "_id");
  const created = createdAt(doc, id);
  return {
    id,
    created_by: requireHex(doc.createdBy, "reportdefinitions", doc._id, "createdBy"),
    name: trimmed(doc.name) ?? "",
    enabled: bool(doc.enabled, true),
    frequency: str(doc.frequency),
    scope: json(scopeList(doc.scope), []),
    hour: int(doc.hour),
    minute: opt(doc, "minute", int),
    day_of_week: int(doc.dayOfWeek),
    day_of_month: int(doc.dayOfMonth),
    interval_days: int(doc.intervalDays),
    start_date: str(doc.startDate),
    timezone: trimmed(doc.timezone),
    recipient_mode: str(doc.recipientMode),
    recipient_emails: json(doc.recipientEmails, []),
    next_run_at: ms(doc.nextRunAt),
    last_sent_at: ms(doc.lastSentAt),
    last_error: str(doc.lastError),
    created_at: created,
    updated_at: ms(doc.updatedAt) ?? created,
  };
}

export function federatedInstanceRow(doc: MongoDoc): Row {
  const id = requireHex(doc._id, "federatedinstances", doc._id, "_id");
  return {
    id,
    label: str(doc.label) ?? "",
    remote_url: str(doc.remoteUrl) ?? "",
    // Secreto del par: tal cual, cifrado.
    remote_secret_encrypted: str(doc.remoteSecretEncrypted) ?? "",
    status: opt(doc, "status", str),
    created_by_id: requireHex(doc.createdById, "federatedinstances", doc._id, "createdById"),
    created_at: createdAt(doc, id),
    revoked_at: ms(doc.revokedAt),
    last_successful_sync_at: ms(doc.lastSuccessfulSyncAt),
    notified_down: bool(doc.notifiedDown, false),
  };
}

export function federatedMonitorLinkRow(doc: MongoDoc): Row {
  const id = requireHex(doc._id, "federatedmonitorlinks", doc._id, "_id");
  return {
    id,
    local_monitor_id: requireHex(doc.localMonitorId, "federatedmonitorlinks", doc._id, "localMonitorId"),
    federated_instance_id: requireHex(doc.federatedInstanceId, "federatedmonitorlinks", doc._id, "federatedInstanceId"),
    remote_monitor_id: str(doc.remoteMonitorId) ?? "",
    remote_monitor_label: str(doc.remoteMonitorLabel) ?? "",
    created_by_id: requireHex(doc.createdById, "federatedmonitorlinks", doc._id, "createdById"),
    created_at: createdAt(doc, id),
    last_synced_at: ms(doc.lastSyncedAt),
  };
}

export function enrollmentTokenRow(doc: MongoDoc): Row {
  return {
    id: requireHex(doc._id, "federationenrollmenttokens", doc._id, "_id"),
    token_hash: str(doc.tokenHash) ?? "",
    created_by_id: requireHex(doc.createdById, "federationenrollmenttokens", doc._id, "createdById"),
    expires_at: ms(doc.expiresAt),
  };
}

export function authSessionRow(doc: MongoDoc): Row {
  const id = requireHex(doc._id, "authsessions", doc._id, "_id");
  const created = createdAt(doc, id);
  return {
    id,
    user_id: requireHex(doc.userId, "authsessions", doc._id, "userId"),
    current_jti: str(doc.currentJti) ?? "",
    previous_jti: str(doc.previousJti),
    rotated_at: ms(doc.rotatedAt),
    expires_at: ms(doc.expiresAt),
    last_used_at: ms(doc.lastUsedAt) ?? created,
    user_agent: str(doc.userAgent),
    ip: str(doc.ip),
    legacy_token_hash: str(doc.legacyTokenHash) || null,
    created_at: created,
  };
}

export function attemptThrottleRow(doc: MongoDoc): Row {
  return {
    key: str(doc.key) ?? "",
    attempts: int(doc.attempts) ?? 0,
    locked_until: ms(doc.lockedUntil),
    expires_at: ms(doc.expiresAt),
  };
}

export function auditLogRow(doc: MongoDoc): { row: Row; targetIds: string[] } {
  const id = requireHex(doc._id, "auditlogs", doc._id, "_id");
  const actor = doc.actorId === null || doc.actorId === undefined ? null : requireHex(doc.actorId, "auditlogs", doc._id, "actorId");
  return {
    row: {
      id,
      actor_id: actor,
      action: str(doc.action) ?? "",
      target_type: str(doc.targetType) ?? "",
      metadata: json(doc.metadata, {}),
      created_at: createdAt(doc, id),
    },
    targetIds: Array.isArray(doc.targetIds) ? doc.targetIds.map((t) => String(t)) : [],
  };
}

export function backupRow(doc: MongoDoc): Row {
  const id = requireHex(doc._id, "backups", doc._id, "_id");
  if (doc.payload === undefined || doc.payload === null) throw new SourceDataError("backups", doc._id, "respaldo sin payload");
  return {
    id,
    user_id: requireHex(doc.userId, "backups", doc._id, "userId"),
    strategy: str(doc.strategy),
    // Objeto en claro, o texto sellado por StoredSecrets: JSON de cualquiera de los dos.
    payload: JSON.stringify(doc.payload),
    created_at: createdAt(doc, id),
  };
}

export function debugTraceRow(doc: MongoDoc, monitorId: string): Row {
  return {
    monitor_id: monitorId,
    ts: ms(doc.timestamp),
    trigger: str(doc.trigger) ?? "scheduled",
    duration_ms: int(doc.durationMs) ?? 0,
    context: json(doc.context, {}),
    result: json(doc.result, {}),
    network: json(doc.network, {}),
    decision: json(doc.decision, {}),
    alert: json(doc.alert, {}),
  };
}

export function heartbeatRow(doc: MongoDoc, seriesKey: number, ts: number): Row {
  return {
    series_key: seriesKey,
    ts,
    status: int(doc.status),
    ping: int(doc.ping),
    msg: str(doc.msg),
    cert_expiry: int(doc.certExpiry),
    cert_expiry_at: ms(doc.certExpiryAt),
    domain_expiry: int(doc.domainExpiry),
    is_local_network_down: bool(doc.isLocalNetworkDown, false),
    debug: bool(doc.debug, false),
    error_code: str(doc.errorCode),
  };
}

export function federatedHeartbeatRow(doc: MongoDoc, seriesKey: number, ts: number): Row {
  return { series_key: seriesKey, ts, status: int(doc.status), ping: int(doc.ping) };
}

/** Estado válido de heartbeat (0–4); otro valor no se migra y se informa. */
export function isValidStatus(value: unknown): boolean {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 4;
}

// ── Singletons ─────────────────────────────────────────────────────────────────────────────

export function appSmtpSettingsRow(doc: MongoDoc, id: string): Row {
  return {
    id,
    notification_channel_id: hex(doc.notificationChannelId),
    updated_by_id: requireHex(doc.updatedById, "appsmtpsettings", doc._id, "updatedById"),
    updated_at: ms(doc.updatedAt) ?? idTimestamp(id).getTime(),
  };
}

export function monitoringEngineSettingsRow(doc: MongoDoc, id: string): Row {
  return {
    id,
    degraded_latency_ms: int(doc.degradedLatencyMs),
    accelerated_interval_seconds: int(doc.acceleratedIntervalSeconds),
    flap_threshold: int(doc.flapThreshold),
    flap_window_seconds: int(doc.flapWindowSeconds),
    updated_by_id: requireHex(doc.updatedById, "monitoringenginesettings", doc._id, "updatedById"),
    updated_at: ms(doc.updatedAt) ?? 0,
  };
}

export function federationSettingsRow(doc: MongoDoc, id: string): Row {
  return {
    id,
    own_url: str(doc.ownUrl),
    updated_by_id: requireHex(doc.updatedById, "federationsettings", doc._id, "updatedById"),
    updated_at: ms(doc.updatedAt) ?? 0,
  };
}

export function themeModeSettingsRow(doc: MongoDoc, id: string): Row {
  return {
    id,
    disabled_mode_ids: json(doc.disabledModeIds, []),
    updated_by_id: requireHex(doc.updatedById, "thememodesettings", doc._id, "updatedById"),
    updated_at: ms(doc.updatedAt) ?? 0,
  };
}

export function instanceIdentityRow(doc: MongoDoc, id: string): Row {
  const created = ms(doc.createdAt) ?? 0;
  return {
    id,
    instance_id: str(doc.instanceId),
    sponsor_button_unlocked: bool(doc.sponsorButtonUnlocked, false),
    sponsor_unlocked_at: ms(doc.sponsorUnlockedAt),
    sponsor_unlock_version: str(doc.sponsorUnlockVersion),
    sponsor_unlock_fingerprint: str(doc.sponsorUnlockFingerprint),
    sponsor_proof_origin_id: str(doc.sponsorProofOriginId),
    sponsor_proof_token: str(doc.sponsorProofToken),
    unlock_failed_attempts: int(doc.unlockFailedAttempts) ?? 0,
    unlock_locked_until: ms(doc.unlockLockedUntil),
    last_unlock_attempt_at: ms(doc.lastUnlockAttemptAt),
    created_at: created,
    updated_at: ms(doc.updatedAt) ?? created,
  };
}
