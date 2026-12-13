// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial

const HOUR_MS = 60 * 60 * 1000;

/**
 * Siguiente revisión de CVEs: la última más el intervalo configurado (1–24 h). Si ya pasó (o nunca
 * corrió), toca ahora. Va contada desde la última revisión, no a horas fijas del reloj: así
 * "cada 12 h" son 12 h desde la última descarga, también si fue forzada a mano.
 */
export function nextVulnCheckAt(intervalHours: number, lastRunAt: Date | null, now: Date): Date {
  if (!lastRunAt) return now;
  const step = Math.min(24, Math.max(1, Math.floor(intervalHours))) * HOUR_MS;
  const due = lastRunAt.getTime() + step;
  return due > now.getTime() ? new Date(due) : now;
}
