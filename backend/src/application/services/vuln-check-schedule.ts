// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { getZonedParts, zonedTimeToUtc } from "./report-schedule";

/** Minuto de la hora en que corre la revisión de CVEs: lejos de la detección y de los informes (§5.1). */
export const VULN_CHECK_MINUTE = 7;

/**
 * Siguiente revisión de CVEs después de `after`: al minuto 07 de las horas múltiplo del intervalo,
 * en la zona de `AZKIN_TIMEZONE` (con 3 h: 00:07, 03:07, 06:07…). Si el intervalo no divide al día
 * (ej. 5 h), el último turno del día es más corto: el ciclo arranca de nuevo a las 00:07.
 */
export function nextVulnCheckAt(intervalHours: number, after: Date, timeZone: string): Date {
  const step = Math.min(24, Math.max(1, Math.floor(intervalHours)));
  const today = getZonedParts(after, timeZone);
  for (let dayOffset = 0; dayOffset <= 2; dayOffset++) {
    for (let hour = 0; hour < 24; hour += step) {
      const at = zonedTimeToUtc(today.year, today.month, today.day + dayOffset, hour, VULN_CHECK_MINUTE, timeZone);
      if (at.getTime() > after.getTime()) return at;
    }
  }
  // Inalcanzable: siempre hay un 00:07 dentro de los próximos dos días.
  return new Date(after.getTime() + step * 60 * 60 * 1000);
}
