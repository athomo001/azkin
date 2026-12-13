-- Guarda el código europeo ENISA EUVD (EUVD-YYYY-NNNN) junto al CVE principal y
-- fuerza una única rehidratación inicial en componentes existentes para asociar códigos EUVD.
ALTER TABLE cve_findings ADD COLUMN euvd_id TEXT;
UPDATE monitor_components SET cve_checked_cpe = NULL WHERE cve_checked_cpe IS NOT NULL;
