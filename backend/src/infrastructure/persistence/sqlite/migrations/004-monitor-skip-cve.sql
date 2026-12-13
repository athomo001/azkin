-- Permite omitir el análisis pasivo de software y alertas CVE en monitores individuales
-- (útil para sitios externos monitoreados solo por disponibilidad).
ALTER TABLE monitors ADD COLUMN skip_cve_analysis INTEGER NOT NULL DEFAULT 0 CHECK (skip_cve_analysis IN (0, 1));
