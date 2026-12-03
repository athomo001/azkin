// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IMonitor } from "../../domain/entities/monitor";

/** Duraciones ofrecidas al activar el modo debug (QA-036). `unlimited` = hasta desactivarlo. */
export const DEBUG_DURATIONS = {
  "1h": 60 * 60 * 1000,
  "36h": 36 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  unlimited: null,
} as const;

export type DebugDuration = keyof typeof DEBUG_DURATIONS;
export const DEFAULT_DEBUG_DURATION: DebugDuration = "36h";

export function isDebugDuration(value: unknown): value is DebugDuration {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(DEBUG_DURATIONS, value);
}

/** Fecha de vencimiento para una duración, o null si es sin límite. */
export function computeDebugUntil(duration: DebugDuration, now = new Date()): Date | null {
  const ms = DEBUG_DURATIONS[duration];
  return ms === null ? null : new Date(now.getTime() + ms);
}

/**
 * El modo debug está activo si está encendido y no venció. El vencimiento se evalúa también aquí
 * (no solo en el cron que lo apaga), así un monitor nunca queda sin alertas más allá de su plazo.
 */
export function isDebugActive(monitor: Pick<IMonitor, "debugMode" | "debugUntil">, now = new Date()): boolean {
  if (!monitor.debugMode) return false;
  if (!monitor.debugUntil) return true;
  return new Date(monitor.debugUntil).getTime() > now.getTime();
}
