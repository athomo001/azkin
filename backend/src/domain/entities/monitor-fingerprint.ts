// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial

/** Estado de la detección de versiones de un monitor (spec 11 §3.0 y §6). */
export interface IMonitorFingerprint {
  monitorId: string;
  nextRunAt: Date;
  lastRunAt: Date | null;
  lastDurationMs: number | null;
  /** Visible en el panel de Seguridad. */
  lastError: string | null;
  /** Peticiones de la última corrida (máx. 1 + recursos). */
  requestsMade: number;
  /** Proxy/CDN detectado (p. ej. `cloudflare`, `vercel`) si oculta el origen. */
  lastPlatform?: string | null;
}

/** Tipos de monitor con detección automática (§3.1 y §3.2); el resto se carga a mano (§3.3). */
export const FINGERPRINTABLE_MONITOR_TYPES = ["http", "snmp"] as const;
