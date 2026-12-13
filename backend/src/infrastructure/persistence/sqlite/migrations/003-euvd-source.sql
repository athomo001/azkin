-- Fuente secundaria/alternativa ENISA EUVD (base europea de vulnerabilidades) configurable
-- junto con NVD en modo respaldo (`fallback`) o paralelo (`both`).

ALTER TABLE vulnerability_settings ADD COLUMN euvd_enabled INTEGER NOT NULL DEFAULT 0 CHECK (euvd_enabled IN (0, 1));
ALTER TABLE vulnerability_settings ADD COLUMN euvd_window_end INTEGER;
ALTER TABLE vulnerability_settings ADD COLUMN cve_source_mode TEXT NOT NULL DEFAULT 'fallback' CHECK (cve_source_mode IN ('fallback', 'both'));

-- Amplía los CHECK de `cve_findings` para admitir hallazgos cuyo único ID sea `EUVD-YYYY-NNNN`
-- (cuando no existe alias `CVE-*`) y origen/puntuación `euvd`.
CREATE TABLE cve_findings_v3 (
  id                           TEXT    PRIMARY KEY,
  monitor_id                   TEXT    NOT NULL REFERENCES monitors (id) ON DELETE CASCADE,
  component_id                 TEXT    REFERENCES monitor_components (id) ON DELETE SET NULL,
  cve_id                       TEXT    NOT NULL CHECK (cve_id GLOB 'CVE-[0-9][0-9][0-9][0-9]-[0-9]*' OR cve_id GLOB 'EUVD-[0-9][0-9][0-9][0-9]-[0-9]*'),
  score                        REAL    NOT NULL CHECK (score BETWEEN 0 AND 10),
  score_source                 TEXT    NOT NULL CHECK (score_source IN ('nvd_primary', 'cna', 'opencti', 'euvd')),
  cvss_version                 TEXT    NOT NULL CHECK (cvss_version IN ('4.0', '3.1', '3.0')),
  vector                       TEXT    NOT NULL DEFAULT '',
  description                  TEXT    NOT NULL DEFAULT '',
  kev                          INTEGER NOT NULL DEFAULT 0 CHECK (kev IN (0, 1)),
  epss_score                   REAL    CHECK (epss_score IS NULL OR epss_score BETWEEN 0 AND 1),
  backport_possible            INTEGER NOT NULL DEFAULT 0 CHECK (backport_possible IN (0, 1)),
  source                       TEXT    NOT NULL CHECK (source IN ('nvd', 'opencti', 'euvd')),
  published_at                 INTEGER,
  last_modified_at             INTEGER,
  status                       TEXT    NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'ignored', 'resolved')),
  status_reason                TEXT,
  notified_at                  INTEGER,
  last_escalation_notified_at  INTEGER,
  created_at                   INTEGER NOT NULL,
  updated_at                   INTEGER NOT NULL,
  CHECK (status <> 'ignored' OR length(trim(ifnull(status_reason, ''))) > 0),
  UNIQUE (monitor_id, cve_id)
) STRICT;

INSERT INTO cve_findings_v3 SELECT * FROM cve_findings;
DROP TABLE cve_findings;
ALTER TABLE cve_findings_v3 RENAME TO cve_findings;

CREATE INDEX cve_findings_status_score ON cve_findings (status, score);
CREATE INDEX cve_findings_cve ON cve_findings (cve_id);
CREATE INDEX cve_findings_component ON cve_findings (component_id) WHERE component_id IS NOT NULL;
