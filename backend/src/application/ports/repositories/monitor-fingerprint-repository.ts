// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IMonitorFingerprint } from "../../../domain/entities/monitor-fingerprint";

export interface FingerprintRunRecord {
  ranAt: Date;
  durationMs: number;
  error: string | null;
  requestsMade: number;
  platform?: string | null;
}

/** Estado y programación de la detección de versiones por monitor (spec 11 §3.0). */
export interface IMonitorFingerprintRepository {
  get(monitorId: string): Promise<IMonitorFingerprint | null>;
  findAll(): Promise<IMonitorFingerprint[]>;
  /** Crea la fila si no existe; si existe, no la toca. */
  ensure(monitorId: string, nextRunAt: Date): Promise<void>;
  /**
   * Reclama hasta `limit` monitores activos (`http` o `snmp`) con la detección vencida y mueve su
   * `nextRunAt` al siguiente múltiplo de `intervalMs`, conservando su desfase dentro del intervalo.
   * Es un solo `UPDATE … RETURNING`: dos ticks nunca reclaman el mismo monitor.
   */
  claimDue(now: Date, intervalMs: number, limit: number): Promise<string[]>;
  recordRun(monitorId: string, record: FingerprintRunRecord): Promise<void>;
  setNextRunAt(monitorId: string, nextRunAt: Date): Promise<void>;
  /** Pone todos los monitores en `nextRunAt` = `at` (botón "detectar todo", §7). */
  setAllNextRunAt(at: Date): Promise<number>;
  /** Recalcula la programación de todos (cambio de intervalo, §3.0). */
  reschedule(compute: (monitorId: string) => Date): Promise<number>;
  /** Borra el estado de los monitores que ya no son `http` ni `snmp` (o tienen análisis CVE omitido). */
  pruneNonFingerprintable(): Promise<number>;
  /** Elimina la programación de detección de un monitor puntual. */
  deleteByMonitor(monitorId: string): Promise<void>;
}
