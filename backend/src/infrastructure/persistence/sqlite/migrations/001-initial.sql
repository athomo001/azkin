-- SPDX-FileCopyrightText: 2026 Athan Espinoza
-- SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
--
-- Esquema inicial de Azkin 2.0 (spec 10 §3). Equivale a las 21 colecciones de MongoDB de 1.x.
--
-- Convenciones:
--   * id TEXT de 24 hex en minúsculas (formato ObjectId, ver ids.ts).
--   * Fechas: INTEGER en milisegundos UTC. Booleanos: INTEGER 0/1.
--   * Arreglos y objetos libres: TEXT con JSON válido.
--   * Sin claves foráneas hacia users, monitors ni el resto de las tablas de 1.x: MongoDB no las
--     tenía y la aplicación deja referencias colgando a propósito (al borrar un admin quedan sus
--     monitores, canales y viewers). Una FK cambiaría ese comportamiento y haría fallar la
--     migración de datos existentes. Solo audit_log_targets cuelga de su padre.

-- ── Usuarios y acceso ─────────────────────────────────────────────────────────────────────────

CREATE TABLE users (
  id                         TEXT    PRIMARY KEY,
  email                      TEXT    UNIQUE COLLATE NOCASE,
  username                   TEXT    UNIQUE,
  password_hash              TEXT    NOT NULL,
  role                       TEXT    NOT NULL DEFAULT 'admin' CHECK (role IN ('admin', 'viewer')),
  admin_id                   TEXT,
  permissions                TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(permissions)),
  is_tv_session_enabled      INTEGER NOT NULL DEFAULT 0 CHECK (is_tv_session_enabled IN (0, 1)),
  reset_password_token_hash  TEXT,
  reset_password_expires_at  INTEGER,
  is_blocked                 INTEGER NOT NULL DEFAULT 0 CHECK (is_blocked IN (0, 1)),
  token_version              INTEGER NOT NULL DEFAULT 0,
  preferences                TEXT    NOT NULL DEFAULT '{"themeMode":null}' CHECK (json_valid(preferences)),
  created_at                 INTEGER NOT NULL,
  updated_at                 INTEGER NOT NULL,
  CHECK (role = 'admin' OR admin_id IS NOT NULL)
) STRICT;
CREATE INDEX users_admin_id ON users (admin_id);
CREATE INDEX users_reset_password_token_hash ON users (reset_password_token_hash);

CREATE TABLE auth_sessions (
  id                 TEXT    PRIMARY KEY,
  user_id            TEXT    NOT NULL,
  current_jti        TEXT    NOT NULL,
  previous_jti       TEXT,
  rotated_at         INTEGER,
  expires_at         INTEGER NOT NULL,
  last_used_at       INTEGER NOT NULL,
  user_agent         TEXT,
  ip                 TEXT,
  legacy_token_hash  TEXT,
  created_at         INTEGER NOT NULL
) STRICT;
CREATE INDEX auth_sessions_user_id ON auth_sessions (user_id);
CREATE INDEX auth_sessions_expires_at ON auth_sessions (expires_at);
CREATE UNIQUE INDEX auth_sessions_legacy_token_hash ON auth_sessions (legacy_token_hash) WHERE legacy_token_hash IS NOT NULL;

CREATE TABLE attempt_throttles (
  key           TEXT    PRIMARY KEY,
  attempts      INTEGER NOT NULL DEFAULT 0,
  locked_until  INTEGER,
  expires_at    INTEGER NOT NULL
) STRICT;
CREATE INDEX attempt_throttles_expires_at ON attempt_throttles (expires_at);

CREATE TABLE api_keys (
  id            TEXT    PRIMARY KEY,
  admin_id      TEXT    NOT NULL,
  name          TEXT    NOT NULL,
  key_hash      TEXT    NOT NULL UNIQUE,
  key_prefix    TEXT    NOT NULL,
  scopes        TEXT    NOT NULL DEFAULT '["read"]' CHECK (json_valid(scopes)),
  last_used_at  INTEGER,
  revoked_at    INTEGER,
  created_at    INTEGER NOT NULL
) STRICT;
CREATE INDEX api_keys_admin_id ON api_keys (admin_id);

-- ── Monitores, canales y mantenimiento ────────────────────────────────────────────────────────

CREATE TABLE monitors (
  id                                   TEXT    PRIMARY KEY,
  user_id                              TEXT    NOT NULL,
  name                                 TEXT    NOT NULL,
  type                                 TEXT    NOT NULL CHECK (type IN ('http', 'ping', 'port', 'dns', 'push', 'snmp')),
  target                               TEXT,
  port                                 INTEGER,
  port_protocol                        TEXT    DEFAULT 'tcp' CHECK (port_protocol IS NULL OR port_protocol IN ('tcp', 'udp')),
  interval                             INTEGER NOT NULL DEFAULT 60,
  retries                              INTEGER NOT NULL DEFAULT 0,
  retry_interval                       INTEGER NOT NULL DEFAULT 60,
  push_token                           TEXT,
  keyword                              TEXT,
  keyword_method                       TEXT    DEFAULT 'presence' CHECK (keyword_method IS NULL OR keyword_method IN ('presence', 'absence')),
  dns_resolver                         TEXT,
  dns_record_type                      TEXT    DEFAULT 'A' CHECK (dns_record_type IS NULL OR dns_record_type IN ('A', 'AAAA', 'CNAME', 'MX', 'TXT')),
  snmp_version                         TEXT    DEFAULT 'v2c' CHECK (snmp_version IS NULL OR snmp_version IN ('v1', 'v2c', 'v3')),
  snmp_community                       TEXT    DEFAULT 'public',
  snmp_port                            INTEGER DEFAULT 161,
  snmp_oid                             TEXT    DEFAULT '1.3.6.1.2.1.1.5.0',
  snmp_v3_username                     TEXT    DEFAULT '',
  snmp_v3_auth_protocol                TEXT    DEFAULT 'md5' CHECK (snmp_v3_auth_protocol IS NULL OR snmp_v3_auth_protocol IN ('md5', 'sha')),
  snmp_v3_auth_key                     TEXT    DEFAULT '',
  snmp_v3_priv_protocol                TEXT    DEFAULT 'des' CHECK (snmp_v3_priv_protocol IS NULL OR snmp_v3_priv_protocol IN ('des', 'aes')),
  snmp_v3_priv_key                     TEXT    DEFAULT '',
  "group"                              TEXT,
  tags                                 TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(tags)),
  is_active                            INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  notification_ids                     TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(notification_ids)),
  headers                              TEXT    NOT NULL DEFAULT '{}' CHECK (json_valid(headers)),
  user_agent                           TEXT    DEFAULT '',
  ignore_tls                           INTEGER NOT NULL DEFAULT 0 CHECK (ignore_tls IN (0, 1)),
  same_host_as_azkin                   INTEGER NOT NULL DEFAULT 0 CHECK (same_host_as_azkin IN (0, 1)),
  integrity_enabled                    INTEGER NOT NULL DEFAULT 0 CHECK (integrity_enabled IN (0, 1)),
  integrity_profile                    TEXT    DEFAULT 'static' CHECK (integrity_profile IS NULL OR integrity_profile IN ('static', 'dynamic')),
  integrity_ignored_css_selectors      TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(integrity_ignored_css_selectors)),
  integrity_visual_masks               TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(integrity_visual_masks)),
  integrity_allowed_scripts            TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(integrity_allowed_scripts)),
  integrity_threshold                  REAL    DEFAULT 0.1,
  imported_from_federated_instance_id  TEXT,
  last_outage_started_at               INTEGER,
  ongoing_outage_started_at            INTEGER,
  outage_recovery_up_since             INTEGER,
  debug_mode                           INTEGER NOT NULL DEFAULT 0 CHECK (debug_mode IN (0, 1)),
  debug_until                          INTEGER,
  debug_started_by                     TEXT,
  created_at                           INTEGER NOT NULL,
  updated_at                           INTEGER NOT NULL
) STRICT;
CREATE INDEX monitors_user_id_group ON monitors (user_id, "group");
CREATE INDEX monitors_group ON monitors ("group");
CREATE INDEX monitors_push_token ON monitors (push_token);
CREATE INDEX monitors_imported_from_federated_instance_id ON monitors (imported_from_federated_instance_id);
CREATE INDEX monitors_debug_mode ON monitors (debug_mode);

CREATE TABLE notifications (
  id          TEXT    PRIMARY KEY,
  user_id     TEXT    NOT NULL,
  name        TEXT    NOT NULL,
  type        TEXT    NOT NULL CHECK (type IN ('email', 'slack', 'telegram', 'discord', 'webhook')),
  config      TEXT    NOT NULL DEFAULT '{}' CHECK (json_valid(config)),
  is_active   INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  events      TEXT    NOT NULL DEFAULT '"all"' CHECK (json_valid(events)),
  templates   TEXT    NOT NULL DEFAULT '{}' CHECK (json_valid(templates)),
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
) STRICT;
CREATE INDEX notifications_user_id ON notifications (user_id);

CREATE TABLE maintenance_windows (
  id           TEXT    PRIMARY KEY,
  created_by   TEXT    NOT NULL,
  name         TEXT    NOT NULL,
  description  TEXT,
  scope        TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(scope)),
  mode         TEXT    NOT NULL CHECK (mode IN ('immediate', 'scheduled')),
  start_at     INTEGER,
  end_at       INTEGER,
  closed_at    INTEGER,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
) STRICT;
CREATE INDEX maintenance_windows_created_by ON maintenance_windows (created_by);
CREATE INDEX maintenance_windows_active ON maintenance_windows (closed_at, mode, start_at, end_at);

CREATE TABLE report_definitions (
  id               TEXT    PRIMARY KEY,
  created_by       TEXT    NOT NULL,
  name             TEXT    NOT NULL,
  enabled          INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  frequency        TEXT    NOT NULL CHECK (frequency IN ('daily', 'weekly', 'monthly', 'interval')),
  scope            TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(scope)),
  hour             INTEGER NOT NULL CHECK (hour BETWEEN 0 AND 23),
  minute           INTEGER DEFAULT 0 CHECK (minute IS NULL OR minute BETWEEN 0 AND 59),
  day_of_week      INTEGER CHECK (day_of_week IS NULL OR day_of_week BETWEEN 0 AND 6),
  day_of_month     INTEGER CHECK (day_of_month IS NULL OR day_of_month BETWEEN 1 AND 31),
  interval_days    INTEGER CHECK (interval_days IS NULL OR interval_days BETWEEN 1 AND 365),
  start_date       TEXT,
  timezone         TEXT,
  recipient_mode   TEXT    NOT NULL CHECK (recipient_mode IN ('default_alert_email', 'custom_list')),
  recipient_emails TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(recipient_emails)),
  next_run_at      INTEGER,
  last_sent_at     INTEGER,
  last_error       TEXT,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL
) STRICT;
CREATE INDEX report_definitions_created_by ON report_definitions (created_by);
CREATE INDEX report_definitions_due ON report_definitions (enabled, next_run_at);

CREATE TABLE backups (
  id          TEXT    PRIMARY KEY,
  user_id     TEXT    NOT NULL,
  strategy    TEXT    NOT NULL CHECK (strategy IN ('accumulate', 'replace')),
  -- JSON del payload, o un texto JSON con el payload sellado (StoredSecrets).
  payload     TEXT    NOT NULL CHECK (json_valid(payload)),
  created_at  INTEGER NOT NULL
) STRICT;
CREATE INDEX backups_user_id ON backups (user_id);
CREATE INDEX backups_created_at ON backups (created_at);

-- ── Auditoría ─────────────────────────────────────────────────────────────────────────────────

CREATE TABLE audit_logs (
  id                   TEXT    PRIMARY KEY,
  actor_id             TEXT,
  action               TEXT    NOT NULL,
  target_type          TEXT    NOT NULL,
  metadata             TEXT    NOT NULL DEFAULT '{}' CHECK (json_valid(metadata)),
  metadata_monitor_id  TEXT    GENERATED ALWAYS AS (CAST(json_extract(metadata, '$.monitorId') AS TEXT)) VIRTUAL,
  created_at           INTEGER NOT NULL
) STRICT;
CREATE INDEX audit_logs_created_at ON audit_logs (created_at);
CREATE INDEX audit_logs_action ON audit_logs (action);
CREATE INDEX audit_logs_actor_id ON audit_logs (actor_id);
CREATE INDEX audit_logs_metadata_monitor_id ON audit_logs (metadata_monitor_id, created_at);

-- targetIds de cada registro, en orden; una fila por ID para poder buscar por cualquiera de ellos.
CREATE TABLE audit_log_targets (
  audit_log_id  TEXT    NOT NULL REFERENCES audit_logs (id) ON DELETE CASCADE,
  position      INTEGER NOT NULL,
  target_id     TEXT    NOT NULL,
  PRIMARY KEY (audit_log_id, position)
) STRICT, WITHOUT ROWID;
CREATE INDEX audit_log_targets_target_id ON audit_log_targets (target_id);

-- ── Federación ────────────────────────────────────────────────────────────────────────────────

CREATE TABLE federated_instances (
  id                       TEXT    PRIMARY KEY,
  label                    TEXT    NOT NULL,
  remote_url               TEXT    NOT NULL,
  remote_secret_encrypted  TEXT    NOT NULL,
  status                   TEXT    NOT NULL DEFAULT 'enrolled' CHECK (status IN ('enrolled', 'revoked')),
  created_by_id            TEXT    NOT NULL,
  created_at               INTEGER NOT NULL,
  revoked_at               INTEGER,
  last_successful_sync_at  INTEGER,
  notified_down            INTEGER NOT NULL DEFAULT 0 CHECK (notified_down IN (0, 1))
) STRICT;

CREATE TABLE federated_monitor_links (
  id                     TEXT    PRIMARY KEY,
  local_monitor_id       TEXT    NOT NULL,
  federated_instance_id  TEXT    NOT NULL,
  remote_monitor_id      TEXT    NOT NULL,
  remote_monitor_label   TEXT    NOT NULL,
  created_by_id          TEXT    NOT NULL,
  created_at             INTEGER NOT NULL,
  last_synced_at         INTEGER,
  UNIQUE (local_monitor_id, federated_instance_id, remote_monitor_id)
) STRICT;
CREATE INDEX federated_monitor_links_federated_instance_id ON federated_monitor_links (federated_instance_id);

CREATE TABLE federation_enrollment_tokens (
  id             TEXT    PRIMARY KEY,
  token_hash     TEXT    NOT NULL UNIQUE,
  created_by_id  TEXT    NOT NULL,
  expires_at     INTEGER NOT NULL
) STRICT;
CREATE INDEX federation_enrollment_tokens_expires_at ON federation_enrollment_tokens (expires_at);

-- ── Series de tiempo ──────────────────────────────────────────────────────────────────────────

-- Clave numérica corta por serie: evita repetir 24 caracteres en millones de filas de heartbeats.
CREATE TABLE series (
  key     INTEGER PRIMARY KEY AUTOINCREMENT,
  kind    TEXT    NOT NULL CHECK (kind IN ('monitor', 'federated_link')),
  ref_id  TEXT    NOT NULL UNIQUE
) STRICT;

CREATE TABLE heartbeats (
  series_key             INTEGER NOT NULL,
  ts                     INTEGER NOT NULL,
  status                 INTEGER NOT NULL CHECK (status BETWEEN 0 AND 4),
  ping                   INTEGER,
  msg                    TEXT,
  cert_expiry            INTEGER,
  cert_expiry_at         INTEGER,
  domain_expiry          INTEGER,
  is_local_network_down  INTEGER NOT NULL DEFAULT 0 CHECK (is_local_network_down IN (0, 1)),
  debug                  INTEGER NOT NULL DEFAULT 0 CHECK (debug IN (0, 1)),
  error_code             TEXT,
  PRIMARY KEY (series_key, ts)
) STRICT, WITHOUT ROWID;
CREATE INDEX heartbeats_ts ON heartbeats (ts);

CREATE TABLE federated_heartbeats (
  series_key  INTEGER NOT NULL,
  ts          INTEGER NOT NULL,
  status      INTEGER NOT NULL CHECK (status BETWEEN 0 AND 4),
  ping        INTEGER,
  PRIMARY KEY (series_key, ts)
) STRICT, WITHOUT ROWID;
CREATE INDEX federated_heartbeats_ts ON federated_heartbeats (ts);

CREATE TABLE monitor_debug_traces (
  id           INTEGER PRIMARY KEY,
  monitor_id   TEXT    NOT NULL,
  ts           INTEGER NOT NULL,
  "trigger"    TEXT    NOT NULL,
  duration_ms  INTEGER NOT NULL,
  context      TEXT    NOT NULL DEFAULT '{}' CHECK (json_valid(context)),
  result       TEXT    NOT NULL DEFAULT '{}' CHECK (json_valid(result)),
  network      TEXT    NOT NULL DEFAULT '{}' CHECK (json_valid(network)),
  decision     TEXT    NOT NULL DEFAULT '{}' CHECK (json_valid(decision)),
  alert        TEXT    NOT NULL DEFAULT '{}' CHECK (json_valid(alert))
) STRICT;
CREATE INDEX monitor_debug_traces_monitor_id_ts ON monitor_debug_traces (monitor_id, ts);
CREATE INDEX monitor_debug_traces_ts ON monitor_debug_traces (ts);

-- ── Singletons (una fila con el ID fijo de 1.x) ───────────────────────────────────────────────

CREATE TABLE app_smtp_settings (
  id                       TEXT    PRIMARY KEY CHECK (id = '000000000000000000000002'),
  notification_channel_id  TEXT,
  updated_by_id            TEXT    NOT NULL,
  updated_at               INTEGER NOT NULL
) STRICT;

CREATE TABLE monitoring_engine_settings (
  id                            TEXT    PRIMARY KEY CHECK (id = '000000000000000000000003'),
  degraded_latency_ms           INTEGER,
  accelerated_interval_seconds  INTEGER,
  flap_threshold                INTEGER,
  flap_window_seconds           INTEGER,
  updated_by_id                 TEXT    NOT NULL,
  updated_at                    INTEGER NOT NULL
) STRICT;

CREATE TABLE federation_settings (
  id             TEXT    PRIMARY KEY CHECK (id = '000000000000000000000004'),
  own_url        TEXT,
  updated_by_id  TEXT    NOT NULL,
  updated_at     INTEGER NOT NULL
) STRICT;

CREATE TABLE theme_mode_settings (
  id                 TEXT    PRIMARY KEY CHECK (id = '000000000000000000000005'),
  disabled_mode_ids  TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(disabled_mode_ids)),
  updated_by_id      TEXT    NOT NULL,
  updated_at         INTEGER NOT NULL
) STRICT;

CREATE TABLE instance_identity (
  id                          TEXT    PRIMARY KEY CHECK (id = '000000000000000000000006'),
  instance_id                 TEXT    NOT NULL,
  sponsor_button_unlocked     INTEGER NOT NULL DEFAULT 0 CHECK (sponsor_button_unlocked IN (0, 1)),
  sponsor_unlocked_at         INTEGER,
  sponsor_unlock_version      TEXT,
  sponsor_unlock_fingerprint  TEXT,
  sponsor_proof_origin_id     TEXT,
  sponsor_proof_token         TEXT,
  unlock_failed_attempts      INTEGER NOT NULL DEFAULT 0,
  unlock_locked_until         INTEGER,
  last_unlock_attempt_at      INTEGER,
  created_at                  INTEGER NOT NULL,
  updated_at                  INTEGER NOT NULL
) STRICT;

-- instance_id es inmutable (en 1.x lo garantizaba Mongoose con `immutable: true`).
CREATE TRIGGER instance_identity_instance_id_immutable
BEFORE UPDATE OF instance_id ON instance_identity
WHEN NEW.instance_id IS NOT OLD.instance_id
BEGIN
  SELECT RAISE(ABORT, 'instance_id es inmutable');
END;
