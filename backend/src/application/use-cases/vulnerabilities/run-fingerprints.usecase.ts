// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import pLimit from "p-limit";
import { IMonitor } from "../../../domain/entities/monitor";
import { FINGERPRINTABLE_MONITOR_TYPES } from "../../../domain/entities/monitor-fingerprint";
import { ICveFindingRepository } from "../../ports/repositories/cve-finding-repository";
import { IMonitorComponentRepository } from "../../ports/repositories/monitor-component-repository";
import { IMonitorFingerprintRepository } from "../../ports/repositories/monitor-fingerprint-repository";
import { IMonitorRepository } from "../../ports/repositories/monitor-repository";
import { IVulnerabilitySettingsRepository } from "../../ports/repositories/vulnerability-settings-repository";
import { IComponentFingerprinter } from "../../ports/services/component-fingerprinter";
import { fingerprintIntervalMs, nextFingerprintRunAt } from "../../services/fingerprint-schedule";
import { getErrorMessage } from "../../services/get-error-message";
import { reconcileComponents } from "../../services/reconcile-components";
import { logger } from "../../../infrastructure/logger";

/** Monitores por tick y cuántos a la vez (spec 11 §3.0). */
export const FINGERPRINT_MAX_PER_TICK = 10;
export const FINGERPRINT_CONCURRENCY = 3;
/** Cada cuánto se da de alta en la programación a los monitores nuevos. */
export const FINGERPRINT_SYNC_EVERY_MS = 10 * 60 * 1000;

export const GONE_RESOLUTION_REASON = "El componente dejó de detectarse en 3 corridas seguidas";

export interface FingerprintRunSummary {
  monitorId: string;
  success: boolean;
  error?: string;
  inserted: number;
  updated: number;
  gone: number;
  /** Apareció software nuevo o cambió una versión: hay que cruzarlo de nuevo con los CVE. */
  inventoryChanged?: boolean;
}

/** Avance de una detección forzada de todos los sitios (botón del panel). */
export interface ManualDetectionProgress {
  total: number;
  done: number;
  startedAt: Date;
}

export function isFingerprintable(monitor: IMonitor): boolean {
  return (FINGERPRINTABLE_MONITOR_TYPES as readonly string[]).includes(monitor.type) && !monitor.skipCveAnalysis;
}

/**
 * Detección de versiones programada (spec 11 §3.0 y §3.5). La invoca el tick de cada minuto:
 *  - cada 10 minutos da de alta en la programación a los monitores `http`/`snmp` nuevos, cada uno
 *    con su desfase dentro del intervalo, y borra el estado de los que cambiaron de tipo;
 *  - reclama atómicamente hasta 10 monitores vencidos y los corre de a 3;
 *  - concilia lo detectado con el inventario guardado y resuelve los hallazgos de lo que se fue.
 * Con las alertas de CVE apagadas (`enabled = false`) no hace nada: no sale ninguna petición.
 * Si el tick anterior sigue corriendo, este no hace nada.
 */
export class RunFingerprintsUseCase {
  private running = false;
  private lastSyncAt = Number.NEGATIVE_INFINITY;
  private manual: ManualDetectionProgress | null = null;

  constructor(
    private readonly monitors: IMonitorRepository,
    private readonly fingerprints: IMonitorFingerprintRepository,
    private readonly components: IMonitorComponentRepository,
    private readonly findings: ICveFindingRepository,
    private readonly settings: IVulnerabilitySettingsRepository,
    private readonly fingerprinter: IComponentFingerprinter,
  ) {}

  async execute(now: Date = new Date()): Promise<FingerprintRunSummary[]> {
    if (this.running) return [];
    this.running = true;
    try {
      const settings = await this.settings.get();
      if (!settings.enabled) return [];
      const intervalMs = fingerprintIntervalMs(settings.fingerprintIntervalHours);

      if (now.getTime() - this.lastSyncAt >= FINGERPRINT_SYNC_EVERY_MS) {
        await this.syncSchedule(intervalMs, now);
        this.lastSyncAt = now.getTime();
      }

      const due = await this.fingerprints.claimDue(now, intervalMs, FINGERPRINT_MAX_PER_TICK);
      const limit = pLimit(FINGERPRINT_CONCURRENCY);
      const results = await Promise.all(
        due.map((monitorId) =>
          limit(async () => {
            const monitor = await this.monitors.findById(monitorId);
            if (!monitor) return null;
            return this.runOne(monitor, settings.fingerprintMaxAssets, new Date());
          }),
        ),
      );
      return results.filter((r): r is FingerprintRunSummary => r !== null);
    } finally {
      this.running = false;
    }
  }

  /** Avance de la detección forzada en curso, o `null` si no hay ninguna. */
  manualProgress(): ManualDetectionProgress | null {
    return this.manual ? { ...this.manual } : null;
  }

  /**
   * Detecta ya todos los `monitors`, de a {@link FINGERPRINT_CONCURRENCY}, en segundo plano, y
   * al terminar llama `onDone` (el cruce con los CVE, para que lo detectado tenga hallazgos sin
   * esperar a la próxima revisión). Devuelve `false` si ya hay una en curso.
   */
  startAll(monitors: IMonitor[], maxAssets: number, onDone: () => Promise<unknown>): boolean {
    if (this.manual) return false;
    const progress: ManualDetectionProgress = { total: monitors.length, done: 0, startedAt: new Date() };
    this.manual = progress;
    void (async () => {
      try {
        const limit = pLimit(FINGERPRINT_CONCURRENCY);
        await Promise.all(
          monitors.map((monitor) =>
            limit(async () => {
              await this.runOne(monitor, maxAssets, new Date());
              progress.done++;
            }),
          ),
        );
      } catch (err) {
        logger.error(`[Vulnerabilidades] La detección forzada falló: ${getErrorMessage(err)}`);
      } finally {
        this.manual = null;
      }
      // Sin pausa entre una y otra: `onDone` marca su propio "en curso" antes de su primer await.
      await onDone().catch((err: unknown) => {
        logger.error(`[Vulnerabilidades] El cruce tras la detección forzada falló: ${getErrorMessage(err)}`);
      });
    })();
    return true;
  }

  /** Da de alta a los monitores que faltan y borra el estado de los que ya no aplican. */
  async syncSchedule(intervalMs: number, now: Date): Promise<void> {
    const known = new Set((await this.fingerprints.findAll()).map((f) => f.monitorId));
    for (const monitor of await this.monitors.findAllActive()) {
      if (!isFingerprintable(monitor) || known.has(monitor.id)) continue;
      await this.fingerprints.ensure(monitor.id, nextFingerprintRunAt(monitor.id, intervalMs, now));
    }
    await this.fingerprints.pruneNonFingerprintable();
  }

  /** Recalcula la programación de todos con un intervalo nuevo (§3.0). */
  async reschedule(intervalHours: number, now: Date = new Date()): Promise<number> {
    const intervalMs = fingerprintIntervalMs(intervalHours);
    return this.fingerprints.reschedule((monitorId) => nextFingerprintRunAt(monitorId, intervalMs, now));
  }

  /**
   * Corre la detección de un monitor y guarda el resultado. Nunca lanza: un error queda en
   * `lastError` del monitor (visible en el panel). Lo usa también la detección a mano (§7).
   * El resultado se guarda solo si el monitor ya está en la programación (`ensure`).
   */
  async runOne(monitor: IMonitor, maxAssets: number, now: Date = new Date()): Promise<FingerprintRunSummary> {
    const started = Date.now();
    const summary: FingerprintRunSummary = { monitorId: monitor.id, success: false, inserted: 0, updated: 0, gone: 0 };
    let requestsMade = 0;
    let error: string | null = null;
    let platform: string | null = null;
    try {
      if (monitor.skipCveAnalysis) throw new Error("El análisis CVE está omitido para este monitor");
      if (!isFingerprintable(monitor)) throw new Error(`Los monitores ${monitor.type} no tienen detección automática`);
      const detected = await this.fingerprinter.fingerprint(monitor, { maxAssets }).catch((err: unknown) => {
        const failure = this.fingerprinter.describeFailure(err);
        requestsMade = failure.requestsMade;
        platform = failure.platform ?? null;
        throw new Error(failure.message);
      });
      requestsMade = detected.requestsMade;
      platform = detected.platform ?? null;
      const existing = await this.components.findByMonitor(monitor.id);
      const { changes, goneIds, versionChangedIds } = reconcileComponents(monitor.id, existing, detected.components, now);
      await this.components.applyChanges(changes);
      if (goneIds.length > 0) await this.findings.resolveByComponents(goneIds, GONE_RESOLUTION_REASON);
      Object.assign(summary, {
        success: true,
        inserted: changes.inserts.length,
        updated: changes.updates.length,
        gone: goneIds.length,
        inventoryChanged: changes.inserts.length > 0 || versionChangedIds.length > 0,
      });
    } catch (err) {
      error = getErrorMessage(err);
      summary.error = error;
      logger.warn(`[Vulnerabilidades] Detección de "${monitor.name}" falló: ${error}`);
    }
    try {
      await this.fingerprints.recordRun(monitor.id, { ranAt: now, durationMs: Date.now() - started, error, requestsMade, platform });
    } catch (err) {
      logger.error(`[Vulnerabilidades] No se pudo guardar el resultado de la detección de "${monitor.name}": ${getErrorMessage(err)}`);
    }
    return summary;
  }
}
