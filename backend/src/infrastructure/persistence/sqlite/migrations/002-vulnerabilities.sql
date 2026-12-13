-- Alertas de CVE (spec 11; tablas de spec 10 §11.2). Mismas convenciones que 001: IDs de 24 hex,
-- fechas en ms desde epoch, JSON validado con json_valid y enums con CHECK.

-- Inventario de software de cada monitor (spec 11 §4 y §6).
CREATE TABLE monitor_components (
  id                       TEXT    PRIMARY KEY,
  monitor_id               TEXT    NOT NULL REFERENCES monitors (id) ON DELETE CASCADE,
  kind                     TEXT    NOT NULL CHECK (kind IN ('application', 'os', 'runtime', 'library', 'plugin', 'theme')),
  -- Nombre para mostrar (`nginx`, `jQuery`, `Contact Form 7 for WordPress`).
  name                     TEXT    NOT NULL,
  -- NULL mientras no se conozca el vendor de NVD (plugin sin resolver, alta manual sin CPE).
  vendor                   TEXT,
  product                  TEXT    NOT NULL,
  version                  TEXT,
  version_confidence       TEXT    NOT NULL CHECK (version_confidence IN ('exact', 'partial', 'none')),
  cpe                      TEXT,
  status                   TEXT    NOT NULL CHECK (status IN ('auto', 'suggested', 'confirmed', 'ignored', 'gone')),
  source                   TEXT    NOT NULL CHECK (source IN ('http_header', 'html_meta', 'html_attr', 'html_comment', 'asset_url',
                                     'asset_banner', 'cdn_path', 'cookie', 'snmp_sysdescr', 'manual', 'inherited')),
  rule_id                  TEXT,
  -- Clave estable de la detección (`vendor:producto` antes de resolver el CPE; en librerías, con la
  -- versión). Une las corridas aunque el vendor se resuelva después. NULL en las altas manuales.
  detection_key            TEXT,
  evidence                 TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(evidence)),
  version_history          TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(version_history)),
  missed_runs              INTEGER NOT NULL DEFAULT 0 CHECK (missed_runs >= 0),
  os_context               TEXT,
  match_os                 INTEGER NOT NULL DEFAULT 0 CHECK (match_os IN (0, 1)),
  version_drift            TEXT    CHECK (version_drift IS NULL OR json_valid(version_drift)),
  inherit_from_monitor_id  TEXT    REFERENCES monitors (id) ON DELETE SET NULL,
  -- CPE con el que ya se hizo la carga inicial de CVEs (spec 11 §5.2). Si el CPE cambia (otra
  -- versión, otro vendor), la carga se repite.
  cve_checked_cpe          TEXT,
  first_seen_at            INTEGER NOT NULL,
  last_seen_at             INTEGER NOT NULL,
  confirmed_at             INTEGER,
  confirmed_by             TEXT    REFERENCES users (id) ON DELETE SET NULL,
  created_at               INTEGER NOT NULL,
  updated_at               INTEGER NOT NULL
) STRICT;
-- En SQLite dos NULL no chocan en un UNIQUE normal: por eso ifnull().
CREATE UNIQUE INDEX monitor_components_identity ON monitor_components (monitor_id, ifnull(vendor, ''), product, ifnull(version, ''));
CREATE INDEX monitor_components_matching ON monitor_components (status, vendor, product);
CREATE INDEX monitor_components_monitor ON monitor_components (monitor_id);
CREATE INDEX monitor_components_inherit ON monitor_components (inherit_from_monitor_id) WHERE inherit_from_monitor_id IS NOT NULL;

-- Estado de la detección por monitor (spec 11 §3.0).
CREATE TABLE monitor_fingerprints (
  monitor_id        TEXT    PRIMARY KEY REFERENCES monitors (id) ON DELETE CASCADE,
  next_run_at       INTEGER NOT NULL,
  last_run_at       INTEGER,
  last_duration_ms  INTEGER,
  last_error        TEXT,
  requests_made     INTEGER NOT NULL DEFAULT 0 CHECK (requests_made >= 0),
  updated_at        INTEGER NOT NULL
) STRICT;
CREATE INDEX monitor_fingerprints_due ON monitor_fingerprints (next_run_at);

-- Hallazgos: la pareja (monitor, CVE) (spec 11 §5.3).
CREATE TABLE cve_findings (
  id                           TEXT    PRIMARY KEY,
  monitor_id                   TEXT    NOT NULL REFERENCES monitors (id) ON DELETE CASCADE,
  component_id                 TEXT    REFERENCES monitor_components (id) ON DELETE SET NULL,
  cve_id                       TEXT    NOT NULL CHECK (cve_id GLOB 'CVE-[0-9][0-9][0-9][0-9]-[0-9]*'),
  score                        REAL    NOT NULL CHECK (score BETWEEN 0 AND 10),
  score_source                 TEXT    NOT NULL CHECK (score_source IN ('nvd_primary', 'cna', 'opencti')),
  cvss_version                 TEXT    NOT NULL CHECK (cvss_version IN ('4.0', '3.1', '3.0')),
  vector                       TEXT    NOT NULL DEFAULT '',
  -- Resumen del CVE para la alerta y el panel (recortado).
  description                  TEXT    NOT NULL DEFAULT '',
  kev                          INTEGER NOT NULL DEFAULT 0 CHECK (kev IN (0, 1)),
  epss_score                   REAL    CHECK (epss_score IS NULL OR epss_score BETWEEN 0 AND 1),
  backport_possible            INTEGER NOT NULL DEFAULT 0 CHECK (backport_possible IN (0, 1)),
  source                       TEXT    NOT NULL CHECK (source IN ('nvd', 'opencti')),
  published_at                 INTEGER,
  last_modified_at             INTEGER,
  status                       TEXT    NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'ignored', 'resolved')),
  status_reason                TEXT,
  notified_at                  INTEGER,
  last_escalation_notified_at  INTEGER,
  created_at                   INTEGER NOT NULL,
  updated_at                   INTEGER NOT NULL,
  -- Ignorar un hallazgo pide motivo (spec 11 §5.3).
  CHECK (status <> 'ignored' OR length(trim(ifnull(status_reason, ''))) > 0),
  UNIQUE (monitor_id, cve_id)
) STRICT;
CREATE INDEX cve_findings_status_score ON cve_findings (status, score);
CREATE INDEX cve_findings_cve ON cve_findings (cve_id);
CREATE INDEX cve_findings_component ON cve_findings (component_id) WHERE component_id IS NOT NULL;

-- Configuración de las alertas de CVE: fila única (spec 11 §6, mismo patrón que las demás).
CREATE TABLE vulnerability_settings (
  id                          TEXT    PRIMARY KEY CHECK (id = '000000000000000000000007'),
  enabled                     INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  score_threshold             REAL    NOT NULL DEFAULT 9.0 CHECK (score_threshold BETWEEN 0.1 AND 10),
  fingerprint_interval_hours  INTEGER NOT NULL DEFAULT 24 CHECK (fingerprint_interval_hours BETWEEN 1 AND 168),
  fingerprint_max_assets      INTEGER NOT NULL DEFAULT 20 CHECK (fingerprint_max_assets BETWEEN 0 AND 50),
  vuln_check_interval_hours   INTEGER NOT NULL DEFAULT 2 CHECK (vuln_check_interval_hours BETWEEN 1 AND 24),
  next_vuln_check_at          INTEGER,
  last_vuln_check_at          INTEGER,
  last_vuln_check_error       TEXT,
  email_recipient_mode        TEXT    NOT NULL DEFAULT 'default_alert_email' CHECK (email_recipient_mode IN ('default_alert_email', 'custom_list')),
  email_recipients            TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(email_recipients)),
  nvd_enabled                 INTEGER NOT NULL DEFAULT 1 CHECK (nvd_enabled IN (0, 1)),
  -- Secretos sellados con FieldCipher (como los de canales y monitores).
  nvd_api_key_encrypted       TEXT,
  nvd_window_end              INTEGER,
  opencti_enabled             INTEGER NOT NULL DEFAULT 0 CHECK (opencti_enabled IN (0, 1)),
  opencti_url                 TEXT,
  opencti_mode                TEXT    NOT NULL DEFAULT 'enrichment' CHECK (opencti_mode IN ('enrichment', 'primary')),
  opencti_verify_tls          INTEGER NOT NULL DEFAULT 1 CHECK (opencti_verify_tls IN (0, 1)),
  opencti_token_encrypted     TEXT,
  opencti_last_sync_at        INTEGER,
  updated_by_id               TEXT,
  updated_at                  INTEGER NOT NULL
) STRICT;

-- Caché del diccionario CPE de NVD (spec 11 §3.4 y §7).
CREATE TABLE cpe_lookup_cache (
  query       TEXT    PRIMARY KEY,
  result      TEXT    NOT NULL CHECK (json_valid(result)),
  expires_at  INTEGER NOT NULL
) STRICT;
CREATE INDEX cpe_lookup_cache_expires ON cpe_lookup_cache (expires_at);
