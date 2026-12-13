// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial

export const SKIP_CVE_RESOLUTION_REASON = "Análisis CVE omitido en configuración del monitor";

/** Lo que toca del módulo de vulnerabilidades cuando un monitor cambia `skipCveAnalysis`. */
export interface MonitorVulnCleanup {
  deleteFingerprint(monitorId: string): Promise<void>;
  resolveByMonitor(monitorId: string, reason: string): Promise<number>;
  /** Olvida las cargas iniciales de sus componentes (`cve_checked_cpe`). */
  resetCveChecks(monitorId: string): Promise<number>;
}

/**
 * Aplica el cambio de `skipCveAnalysis` venga de donde venga (edición, edición masiva, importación
 * de activos o respaldo). Al omitirlo: deja de detectar y resuelve sus hallazgos. Al volver a
 * analizarlo: la próxima revisión repite la carga inicial de sus componentes, que reabre los
 * hallazgos resueltos que sigan aplicando (la detección lo vuelve a programar sola).
 */
export async function applySkipCveTransition(
  cleanup: MonitorVulnCleanup | undefined,
  monitorId: string,
  wasSkipped: boolean,
  isSkipped: boolean,
): Promise<void> {
  if (!cleanup || wasSkipped === isSkipped) return;
  if (isSkipped) {
    await cleanup.deleteFingerprint(monitorId);
    await cleanup.resolveByMonitor(monitorId, SKIP_CVE_RESOLUTION_REASON);
  } else {
    await cleanup.resetCveChecks(monitorId);
  }
}
