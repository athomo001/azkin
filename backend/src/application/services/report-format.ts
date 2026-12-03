// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
/**
 * Helpers de formato compartidos por el PDF (pdfmake-report-renderer.ts) y el cuerpo HTML del
 * correo (send-report-email.usecase.ts) — evita duplicar el mismo formateo en dos lugares.
 */

export function formatDurationSeconds(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${remainingSeconds}s`;
  return `${remainingSeconds}s`;
}

export function formatUptimePercent(ratio: number): string {
  return `${(ratio * 100).toFixed(2)}%`;
}

export function formatSignedInteger(value: number): string {
  const rounded = Math.round(value);
  return rounded > 0 ? `+${rounded}` : `${rounded}`;
}

export function formatSignedDurationSeconds(deltaSeconds: number): string {
  const formatted = formatDurationSeconds(Math.abs(deltaSeconds));
  return deltaSeconds > 0 ? `+${formatted}` : deltaSeconds < 0 ? `-${formatted}` : formatted;
}

export function formatSignedPercentPoints(deltaRatio: number): string {
  const points = deltaRatio * 100;
  const rounded = points.toFixed(2);
  return points > 0 ? `+${rounded} pp` : `${rounded} pp`;
}

/**
 * Formatea el rango en la zona horaria de la definición del informe (QA-001). Antes usaba la hora
 * local del proceso — en Docker, UTC — y el rango impreso no coincidía con el reloj del lector.
 * Sin `timeZone` mantiene el comportamiento anterior (hora local del proceso).
 */
export function formatDateRange(from: Date, to: Date, timeZone?: string): string {
  const pad = (n: number): string => String(n).padStart(2, "0");
  const fmt = (d: Date): string => {
    if (timeZone) {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      }).formatToParts(d);
      const get = (type: Intl.DateTimeFormatPartTypes): string => parts.find((p) => p.type === type)?.value ?? "";
      return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
    }
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const suffix = timeZone ? ` (${timeZone})` : "";
  return `${fmt(from)} — ${fmt(to)}${suffix}`;
}
