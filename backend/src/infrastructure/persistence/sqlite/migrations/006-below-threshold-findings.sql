-- Los CVE bajo el umbral pasan a guardarse como hallazgos (sin aviso), para verlos en el panel.
-- Una revisión inicial de cada componente ya revisado trae los que antes se descartaban: lo que
-- ya estaba avisado no vuelve a avisarse.
UPDATE monitor_components SET cve_checked_cpe = NULL WHERE cve_checked_cpe IS NOT NULL;
