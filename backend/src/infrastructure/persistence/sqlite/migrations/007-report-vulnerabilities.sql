-- Permite incluir opcionalmente una sección de vulnerabilidades CVE activas en los informes
-- PDF/correo, filtrando por severidad CVSS mínima configurable por cada informe.
ALTER TABLE report_definitions ADD COLUMN include_vulnerabilities INTEGER NOT NULL DEFAULT 0 CHECK (include_vulnerabilities IN (0, 1));
ALTER TABLE report_definitions ADD COLUMN vulnerability_min_score REAL NOT NULL DEFAULT 6.0 CHECK (vulnerability_min_score BETWEEN 0.1 AND 10);
