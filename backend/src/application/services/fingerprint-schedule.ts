// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { createHash } from "node:crypto";

const HOUR_MS = 60 * 60 * 1000;

export function fingerprintIntervalMs(intervalHours: number): number {
  return Math.max(1, Math.floor(intervalHours)) * HOUR_MS;
}

/**
 * Desfase fijo del monitor dentro del intervalo (spec 11 §3.0), sacado de un hash de su id: así los
 * monitores se reparten a lo largo del intervalo en vez de correr todos juntos, y cada uno corre
 * siempre a la misma altura del intervalo.
 */
export function fingerprintPhaseMs(monitorId: string, intervalMs: number): number {
  const hash = createHash("sha256").update(monitorId).digest();
  return hash.readUInt32BE(0) % intervalMs;
}

/** Primer instante después de `now` que cae en el desfase del monitor. */
export function nextFingerprintRunAt(monitorId: string, intervalMs: number, now: Date): Date {
  const phase = fingerprintPhaseMs(monitorId, intervalMs);
  const at = now.getTime();
  let next = Math.floor(at / intervalMs) * intervalMs + phase;
  if (next <= at) next += intervalMs;
  return new Date(next);
}
