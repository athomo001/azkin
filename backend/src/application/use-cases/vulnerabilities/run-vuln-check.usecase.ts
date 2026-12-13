// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { ICveFinding } from "../../../domain/entities/cve-finding";
import { IMonitor } from "../../../domain/entities/monitor";
import { IMonitorComponent } from "../../../domain/entities/monitor-component";
import { IVulnerabilitySettings } from "../../../domain/entities/vulnerability-settings";
import { ICveFindingRepository } from "../../ports/repositories/cve-finding-repository";
import { IMonitorComponentRepository } from "../../ports/repositories/monitor-component-repository";
import { IMonitorRepository } from "../../ports/repositories/monitor-repository";
import { IVulnerabilitySettingsRepository } from "../../ports/repositories/vulnerability-settings-repository";
import { CveAlert, CveAlertTarget, ICveAlertSender } from "../../ports/services/cve-alert-sender";
import {
  CveQueryTooBroadError,
  CveRecord,
  ICveSource,
  IKevCatalog,
  IOpenCtiClient,
  OpenCtiEnrichment,
} from "../../ports/services/cve-source";
import { CveAlertInfo } from "../../ports/services/notifier";
import { ComponentIndex, indexComponents, isMatchable, matchCve, severityOf } from "../../services/cve-match";
import { getErrorMessage } from "../../services/get-error-message";
import { nextVulnCheckAt } from "../../services/vuln-check-schedule";
import { logger } from "../../../infrastructure/logger";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Solape de cada ventana con la anterior, para los CVE que NVD indexa tarde (§5.1). */
export const NVD_WINDOW_OVERLAP_MS = 15 * MINUTE;
/** Con más atraso que esto se pide en tramos (§5.1). */
export const NVD_MAX_WINDOW_MS = 7 * DAY;
/** Productos con carga inicial pendiente que se consultan por corrida (§5.2). */
export const INITIAL_LOADS_PER_RUN = 20;
/** Mismo formato que exige el CHECK de `cve_findings.cve_id`. */
const VULNERABILITY_ID = /^(CVE|EUVD)-\d{4}-\d+/;
/** El catálogo KEV de CISA se baja como mucho una vez al día (§5.4, F4). */
export const KEV_REFRESH_MS = DAY;
/** CVE cruzados entre una cesión y otra del event loop: SQLite es síncrono (spec 10 §3.8). */
const RECORDS_PER_SLICE = 50;
const yieldToEventLoop = () => new Promise<void>((resolve) => setImmediate(resolve));
/** CVE nombrados en una alerta resumen antes del "y N más". */
const SUMMARY_MAX_CVES = 10;

export interface VulnCheckResult {
  /** Ventana de NVD procesada, si hubo. */
  window: { start: Date; end: Date } | null;
  cvesFetched: number;
  findingsUpserted: number;
  alertsSent: number;
  initialLoads: number;
  errors: string[];
}

export interface RunVulnCheckDeps {
  settings: IVulnerabilitySettingsRepository;
  components: IMonitorComponentRepository;
  findings: ICveFindingRepository;
  monitors: IMonitorRepository;
  cveSource: ICveSource;
  /** Fuente europea alternativa/respaldo (ENISA EUVD). */
  euvdSource?: ICveSource;
  alertSender: ICveAlertSender;
  /** Destinatarios de `default_alert_email` (el correo global de alertas). */
  defaultRecipients: () => Promise<string[]>;
  timeZone: string;
  kevCatalog?: IKevCatalog;
  openCti?: IOpenCtiClient;
}

type Escalation = "kev" | "score";

/** Lo que hay que avisar al terminar la corrida. */
interface PendingAlerts {
  fresh: ICveFinding[];
  initial: ICveFinding[];
  escalations: { finding: ICveFinding; reason: Escalation }[];
}

function productKey(component: IMonitorComponent): string | null {
  if (!component.cpe) return null;
  const f = component.cpe.split(/(?<!\\):/);
  return f.length >= 5 ? `${f[2]}:${f[3]}:${f[4]}` : null;
}

function latest(a: Date | null, b: Date | null): Date | null {
  if (!a) return b;
  if (!b) return a;
  return a.getTime() >= b.getTime() ? a : b;
}

/** Agrega el hallazgo a la lista de avisos si todavía no está (NVD y EUVD pueden traer el mismo CVE). */
function pushOnce(list: ICveFinding[], finding: ICveFinding): void {
  if (!list.some((f) => f.id === finding.id)) list.push(finding);
}

function unescapeCpe(value: string): string {
  return value.replace(/\\(.)/g, "$1");
}

/**
 * Revisión de CVEs (spec 11 §5): la ventana global de NVD cada N horas, la carga inicial de los
 * componentes nuevos, el catálogo KEV y el contexto de OpenCTI; deja los hallazgos y manda las
 * alertas. `tick` la llama el cron de cada minuto y corre cuando pasó el intervalo desde la
 * última revisión, con el reclamo atómico; `run` la corre ya (botón "Revisar ahora", §7).
 */
export class RunVulnCheckUseCase {
  private running = false;
  private runningSince: Date | null = null;
  private recheckPending = false;
  private kevIds: Set<string> | null = null;
  private kevFetchedAt = 0;

  constructor(private readonly deps: RunVulnCheckDeps) {}

  async tick(now: Date = new Date()): Promise<VulnCheckResult | null> {
    const settings = await this.deps.settings.get();
    if (!settings.enabled) return null;
    if (!settings.nextVulnCheckAt) {
      await this.deps.settings.claimVulnCheck(null, nextVulnCheckAt(settings.vulnCheckIntervalHours, settings.lastVulnCheckAt, now));
      return null;
    }
    if (settings.nextVulnCheckAt.getTime() > now.getTime()) return null;
    // El reclamo deja ya la siguiente a un intervalo de ésta: una sola réplica gana.
    const next = nextVulnCheckAt(settings.vulnCheckIntervalHours, now, now);
    if (!(await this.deps.settings.claimVulnCheck(settings.nextVulnCheckAt, next))) return null;
    return this.run(now);
  }

  /** Desde cuándo corre la revisión en curso, o `null` si no hay ninguna. */
  runningSinceAt(): Date | null {
    return this.runningSince;
  }

  /** Corre la revisión ahora. Si ya hay una en curso en este proceso, no hace nada. */
  async run(now: Date = new Date()): Promise<VulnCheckResult | null> {
    if (this.running) return null;
    return this.execute(true, now);
  }

  /**
   * Revisa ya solo el inventario que cambió (componentes nuevos o con otra versión), sin esperar la
   * próxima revisión: trae los CVE de la versión nueva y resuelve los que ya no aplican. Si hay una
   * revisión en curso, corre al terminar esa.
   */
  async recheckInventory(now: Date = new Date()): Promise<VulnCheckResult | null> {
    if (this.running) {
      this.recheckPending = true;
      return null;
    }
    if (!(await this.deps.settings.get()).enabled) return null;
    if (this.running) {
      this.recheckPending = true;
      return null;
    }
    return this.execute(false, now);
  }

  /** `withWindows`: la revisión completa (ventanas de NVD/EUVD y KEV); si no, solo el inventario. */
  private async execute(withWindows: boolean, now: Date): Promise<VulnCheckResult> {
    this.running = true;
    this.runningSince = new Date();
    const result: VulnCheckResult = { window: null, cvesFetched: 0, findingsUpserted: 0, alertsSent: 0, initialLoads: 0, errors: [] };
    try {
      const settings = await this.deps.settings.get();
      const pending: PendingAlerts = { fresh: [], initial: [], escalations: [] };
      const components = (await this.deps.components.findMatchable()).filter(isMatchable);
      await this.resolveUncheckable(components);

      if (!withWindows) {
        if (settings.nvdEnabled || (settings.euvdEnabled && this.deps.euvdSource)) {
          await this.processInitialLoads(settings, components, false, pending, result);
        }
      } else if (settings.nvdEnabled || (settings.euvdEnabled && this.deps.euvdSource)) {
        const index = indexComponents(components);
        let nvdWindowFailed = false;
        if (settings.nvdEnabled) {
          nvdWindowFailed = !(await this.processWindow(
            "NVD",
            this.deps.cveSource,
            settings.nvdWindowEnd,
            settings.vulnCheckIntervalHours,
            (expected, end) => this.deps.settings.advanceNvdWindow(expected, end),
            index,
            settings.scoreThreshold,
            now,
            pending,
            result,
          ));
        }

        const shouldRunEuvd =
          this.deps.euvdSource &&
          settings.euvdEnabled &&
          (!settings.nvdEnabled || settings.cveSourceMode === "both" || nvdWindowFailed);
        if (shouldRunEuvd && this.deps.euvdSource) {
          // Como respaldo de NVD, EUVD cubre desde donde quedó NVD: si NVD funcionó semanas desde
          // la última vez que EUVD lo reemplazó, su cursor viejo pediría todo ese tramo de nuevo.
          const euvdInitialCursor = nvdWindowFailed
            ? latest(settings.euvdWindowEnd, settings.nvdWindowEnd)
            : settings.euvdWindowEnd;
          await this.processWindow(
            "ENISA EUVD",
            this.deps.euvdSource,
            euvdInitialCursor,
            settings.vulnCheckIntervalHours,
            (expected, end) => this.deps.settings.advanceEuvdWindow(expected, end),
            index,
            settings.scoreThreshold,
            now,
            pending,
            result,
            settings.euvdWindowEnd,
          );
        }

        await this.processInitialLoads(settings, components, nvdWindowFailed, pending, result);
      }
      if (withWindows) await this.processKevCatalog(now, pending, result);

      const enrichment = await this.enrich(settings, pending, now, result);
      result.alertsSent = await this.dispatch(settings, pending, enrichment, now, result);
      // La revisión de solo el inventario no cuenta como "última revisión" (no trae lo nuevo de las fuentes).
      if (withWindows) {
        await this.deps.settings.recordVulnCheck(now, result.errors.length ? result.errors.join(" · ").slice(0, 500) : null);
        // También una revisión forzada reinicia la cuenta: la siguiente va a un intervalo de ésta.
        await this.deps.settings.claimVulnCheck(settings.nextVulnCheckAt, nextVulnCheckAt(settings.vulnCheckIntervalHours, now, now));
      } else if (result.errors.length > 0) {
        logger.warn(`[Vulnerabilidades] Revisión del inventario con avisos: ${result.errors.join(" · ")}`);
      }
      return result;
    } catch (err) {
      const message = getErrorMessage(err);
      logger.error(`[Vulnerabilidades] La revisión de CVEs falló: ${message}`);
      result.errors.push(message);
      if (withWindows) await this.deps.settings.recordVulnCheck(now, message.slice(0, 500)).catch(() => undefined);
      return result;
    } finally {
      this.running = false;
      this.runningSince = null;
      if (this.recheckPending) {
        this.recheckPending = false;
        void this.recheckInventory().catch((err: unknown) => {
          logger.error(`[Vulnerabilidades] La revisión del inventario falló: ${getErrorMessage(err)}`);
        });
      }
    }
  }

  /**
   * Resuelve los hallazgos activos de componentes que ya no se pueden cruzar (pasaron a sugerencia,
   * se quedaron sin CPE con otra versión, el Admin apagó el cruce del SO…): sin esto quedarían
   * abiertos para siempre con la versión vieja. Un componente que perdió la versión no se toca:
   * puede ser una lectura fallida y no hay con qué decidir.
   */
  private async resolveUncheckable(matchable: IMonitorComponent[]): Promise<void> {
    const checkable = new Set(matchable.filter((c) => productKey(c) !== null).map((c) => c.id));
    const active = await this.deps.findings.find({ statuses: ["open", "acknowledged"] });
    const suspects = [...new Set(active.filter((f) => f.componentId && !checkable.has(f.componentId)).map((f) => f.componentId!))];
    const toResolve: string[] = [];
    for (const componentId of suspects) {
      const component = await this.deps.components.findById(componentId);
      // Sin CPE pero contrastable: lo sigue cruzando la ventana periódica.
      if (!component || component.version === null || isMatchable(component)) continue;
      toResolve.push(componentId);
    }
    if (toResolve.length > 0) {
      await this.deps.findings.resolveByComponents(toResolve, "El componente ya no se puede contrastar con su versión actual");
    }
  }

  /** §5.1: desde el fin de la ventana anterior (menos 15 min) hasta ahora, en tramos de 7 días. */
  private async processWindow(
    sourceLabel: string,
    source: ICveSource,
    cursorStart: Date | null,
    intervalHours: number,
    advanceCursor: (expected: Date | null, end: Date) => Promise<boolean>,
    index: ComponentIndex,
    threshold: number,
    now: Date,
    pending: PendingAlerts,
    result: VulnCheckResult,
    expectedLockCursor: Date | null = cursorStart,
  ): Promise<boolean> {
    let windowEnd = expectedLockCursor;
    let from = cursorStart ?? new Date(now.getTime() - intervalHours * HOUR);
    if (now.getTime() - from.getTime() > NVD_MAX_WINDOW_MS) {
      logger.warn(`[Vulnerabilidades] ${sourceLabel} tiene ${Math.round((now.getTime() - from.getTime()) / DAY)} días sin revisar: se pide en tramos de 7 días`);
    }
    while (from.getTime() < now.getTime()) {
      const start = new Date(from.getTime() - NVD_WINDOW_OVERLAP_MS);
      const end = new Date(Math.min(now.getTime(), from.getTime() + NVD_MAX_WINDOW_MS));
      let records: CveRecord[];
      try {
        records = await source.fetchModified(start, end);
      } catch (err) {
        // La ventana no avanza: la próxima corrida pide desde el último fin correcto.
        result.errors.push(`${sourceLabel}: ${getErrorMessage(err)}`);
        return false;
      }
      result.cvesFetched += records.length;
      await this.processRecords(records, index, threshold, pending.fresh, pending, result);
      if (!(await advanceCursor(windowEnd, end))) return true; // otra réplica la tomó
      result.window = { start: result.window?.start ?? start, end };
      windowEnd = end;
      from = end;
    }
    return true;
  }

  /** Cruza los CVE con el inventario, guarda los hallazgos y anota qué avisar. */
  private async processRecords(
    records: CveRecord[],
    components: ComponentIndex,
    threshold: number,
    freshList: ICveFinding[],
    pending: PendingAlerts,
    result: VulnCheckResult,
    onMatch?: (component: IMonitorComponent, findingId: string) => void,
    onBelowThresholdMatch?: (component: IMonitorComponent, cveId: string) => void,
  ): Promise<void> {
    const euvdPairs = records
      .filter((r): r is CveRecord & { euvdId: string } => Boolean(r.euvdId && r.euvdId !== r.cveId))
      .map((r) => ({ cveId: r.cveId, euvdId: r.euvdId }));
    if (euvdPairs.length > 0) {
      await this.deps.findings.attachEuvdIds(euvdPairs);
    }

    for (const [i, record] of records.entries()) {
      if (i > 0 && i % RECORDS_PER_SLICE === 0) await yieldToEventLoop();
      let matched = matchCve(record, components);
      if (matched.length === 0) continue;
      if (!VULNERABILITY_ID.test(record.cveId.trim().toUpperCase())) {
        // La base no lo admitiría y cortaría toda la revisión: se salta solo este registro.
        logger.warn(`[Vulnerabilidades] Se ignora un registro con identificador inválido: ${record.cveId}`);
        continue;
      }
      if (record.source === "euvd") {
        matched = await this.supplementNvdFindings(record, matched, pending, onMatch);
        if (matched.length === 0) continue;
      }
      if (!record.best || record.best.score <= 0) {
        // Sin puntuación o informativo (0.0): no se guarda, pero cuenta como vigente para la versión.
        if (onBelowThresholdMatch) {
          for (const component of matched) {
            onBelowThresholdMatch(component, record.cveId);
          }
        }
        continue;
      }
      // De severidad baja en adelante se guarda para verlo en el panel; bajo el umbral nunca se avisa.
      const alertable = record.best.score >= threshold;
      for (const component of matched) {
        const { finding, previous } = await this.deps.findings.upsert({
          monitorId: component.monitorId,
          componentId: component.id,
          cveId: record.cveId,
          euvdId: record.euvdId ?? null,
          score: record.best.score,
          scoreSource: record.best.source,
          cvssVersion: record.best.cvssVersion,
          vector: record.best.vector,
          description: record.description,
          kev: record.kev || (this.kevIds?.has(record.cveId) ?? false),
          epssScore: record.epssScore ?? null,
          backportPossible: component.osContext !== null,
          source: record.source,
          publishedAt: record.publishedAt,
          lastModifiedAt: record.lastModifiedAt,
        });
        result.findingsUpserted++;
        onMatch?.(component, finding.id);
        if (!alertable) {
          if (previous?.status === "resolved") await this.deps.findings.reopenResolved([finding.id]);
          continue;
        }
        if (!previous) {
          pushOnce(freshList, finding);
        } else if (previous.status === "resolved") {
          for (const reopened of await this.deps.findings.reopenResolved([finding.id])) pushOnce(freshList, reopened);
        } else if (finding.status === "ignored") {
          continue;
        } else if (!finding.notifiedAt) {
          pushOnce(freshList, finding);
        } else if (!previous.kev && finding.kev) {
          pending.escalations.push({ finding, reason: "kev" });
        } else if (previous.score < threshold && finding.score >= threshold) {
          pending.escalations.push({ finding, reason: "score" });
        }
      }
    }
  }

  /**
   * Un registro de ENISA EUVD sobre un hallazgo que ya vino de NVD no reemplaza la puntuación, el
   * vector ni la descripción de NVD (la fuente principal): solo suma lo que NVD no trae (código
   * EUVD, KEV, EPSS), aunque su puntuación quede bajo el umbral, y no vuelve a avisar. Devuelve los
   * componentes que no tenían hallazgo de NVD, que siguen el camino normal.
   */
  private async supplementNvdFindings(
    record: CveRecord,
    matched: IMonitorComponent[],
    pending: PendingAlerts,
    onMatch?: (component: IMonitorComponent, findingId: string) => void,
  ): Promise<IMonitorComponent[]> {
    const fromNvd = new Map(
      (await this.deps.findings.find({ cveId: record.cveId }))
        .filter((f) => f.source === "nvd")
        .map((f) => [f.monitorId, f] as const),
    );
    if (fromNvd.size === 0) return matched;
    const rest: IMonitorComponent[] = [];
    for (const component of matched) {
      const finding = fromNvd.get(component.monitorId);
      if (!finding) {
        rest.push(component);
        continue;
      }
      const kev = record.kev && !finding.kev;
      const epss = finding.epssScore === null && record.epssScore != null ? record.epssScore : undefined;
      if (kev || epss !== undefined) {
        await this.deps.findings.applyEnrichment(finding.id, { kev: kev || undefined, epssScore: epss });
        // La copia que ya espera su aviso en esta corrida (de NVD) sale con los datos sumados.
        for (const queued of [...pending.fresh, ...pending.initial].filter((f) => f.id === finding.id)) {
          if (epss !== undefined) queued.epssScore = epss;
          if (kev) queued.kev = true;
        }
        if (epss !== undefined) finding.epssScore = epss;
        if (kev) {
          finding.kev = true;
          const active = finding.status === "open" || finding.status === "acknowledged";
          if (active && finding.notifiedAt && !pending.escalations.some((e) => e.finding.id === finding.id)) {
            pending.escalations.push({ finding, reason: "kev" });
          }
        }
      }
      onMatch?.(component, finding.id);
    }
    return rest;
  }

  /**
   * §5.2: los componentes que nunca se revisaron con su CPE actual piden el historial de su
   * producto una vez. Lo que encuentran va a una alerta resumen; los hallazgos del componente que
   * ya no están en el rango de su versión se resuelven (§5.3).
   */
  private async processInitialLoads(
    settings: IVulnerabilitySettings,
    components: IMonitorComponent[],
    nvdWindowFailed: boolean,
    pending: PendingAlerts,
    result: VulnCheckResult,
  ): Promise<void> {
    const byProduct = new Map<string, IMonitorComponent[]>();
    for (const component of components) {
      if (component.cveCheckedCpe === component.cpe) continue;
      const key = productKey(component);
      if (!key) continue;
      byProduct.set(key, [...(byProduct.get(key) ?? []), component]);
    }
    const useNvd = settings.nvdEnabled;
    const useEuvdAlways = Boolean(this.deps.euvdSource && settings.euvdEnabled && (!useNvd || settings.cveSourceMode === "both"));
    const useEuvdFallback = Boolean(this.deps.euvdSource && settings.euvdEnabled && useNvd && settings.cveSourceMode === "fallback");

    let done = 0;
    for (const [key, group] of byProduct) {
      if (done >= INITIAL_LOADS_PER_RUN) break;
      const [part, vendor, product] = key.split(":");
      const unVendor = unescapeCpe(vendor);
      const unProduct = unescapeCpe(product);
      const collected = new Map<string, CveRecord>();
      let anySucceeded = false;
      let nvdFailed = nvdWindowFailed;

      if (useNvd && !nvdWindowFailed) {
        try {
          for (const rec of await this.deps.cveSource.fetchByProduct(part as "a" | "o" | "h", unVendor, unProduct)) {
            collected.set(rec.cveId, rec);
          }
          anySucceeded = true;
        } catch (err) {
          nvdFailed = true;
          result.errors.push(`NVD (carga inicial de ${group[0].name}): ${getErrorMessage(err)}`);
          if (!useEuvdAlways && !useEuvdFallback) return;
        }
      }

      if (this.deps.euvdSource && (useEuvdAlways || (useEuvdFallback && nvdFailed))) {
        try {
          for (const rec of await this.deps.euvdSource.fetchByProduct(part as "a" | "o" | "h", unVendor, unProduct)) {
            const existing = collected.get(rec.cveId);
            if (!existing) {
              collected.set(rec.cveId, rec);
            } else {
              // En modo paralelo conserva el registro de NVD y fusiona el código europeo EUVD (+ EPSS/KEV si faltaban).
              if (rec.euvdId && !existing.euvdId) existing.euvdId = rec.euvdId;
              if (!existing.best && rec.best) existing.best = rec.best;
              if (rec.kev) existing.kev = true;
              if (existing.epssScore === undefined || existing.epssScore === null) {
                existing.epssScore = rec.epssScore ?? null;
              }
            }
          }
          anySucceeded = true;
        } catch (err) {
          result.errors.push(`ENISA EUVD (carga inicial de ${group[0].name}): ${getErrorMessage(err)}`);
          // Un producto con demasiados resultados queda pendiente sin frenar a los demás; una caída
          // de EUVD sí corta la carga inicial hasta la próxima corrida.
          if (!anySucceeded && !(err instanceof CveQueryTooBroadError)) return;
        }
      }

      if (this.deps.euvdSource && useEuvdFallback && !nvdFailed && collected.size > 0) {
        // Respaldo con NVD sano: EUVD no aporta CVE, pero sí el código europeo de los que trajo NVD.
        try {
          for (const rec of await this.deps.euvdSource.fetchByProduct(part as "a" | "o" | "h", unVendor, unProduct)) {
            const existing = collected.get(rec.cveId);
            if (existing && rec.euvdId && !existing.euvdId) existing.euvdId = rec.euvdId;
          }
        } catch (err) {
          logger.warn(`[Vulnerabilidades] ENISA EUVD (códigos de ${group[0].name}): ${getErrorMessage(err)}`);
        }
      }

      if (!anySucceeded) continue;
      const records = [...collected.values()];
      done++;
      result.initialLoads++;
      result.cvesFetched += records.length;
      const matchedByComponent = new Map<string, Set<string>>();
      const matchedCvesByComponent = new Map<string, Set<string>>();
      await this.processRecords(
        records,
        indexComponents(group),
        settings.scoreThreshold,
        pending.initial,
        pending,
        result,
        (component, findingId) => {
          matchedByComponent.set(component.id, (matchedByComponent.get(component.id) ?? new Set()).add(findingId));
        },
        (component, cveId) => {
          matchedCvesByComponent.set(component.id, (matchedCvesByComponent.get(component.id) ?? new Set()).add(cveId));
        },
      );
      for (const component of group) {
        const still = matchedByComponent.get(component.id) ?? new Set<string>();
        const stillCves = matchedCvesByComponent.get(component.id) ?? new Set<string>();
        const stale = (await this.deps.findings.find({ componentIds: [component.id], statuses: ["open", "acknowledged"] })).filter(
          (f) => !still.has(f.id) && !stillCves.has(f.cveId),
        );
        if (stale.length > 0) {
          await this.deps.findings.resolveMany(
            stale.map((f) => f.id),
            `La versión ${component.version} ya no está en el rango afectado`,
          );
        }
        await this.deps.components.update(component.id, { cveCheckedCpe: component.cpe });
      }
    }
  }

  /** F4: el catálogo KEV de CISA marca los hallazgos con explotación activa conocida (escalamiento, §5.4). */
  private async processKevCatalog(now: Date, pending: PendingAlerts, result: VulnCheckResult): Promise<void> {
    if (!this.deps.kevCatalog || now.getTime() - this.kevFetchedAt < KEV_REFRESH_MS) return;
    try {
      this.kevIds = await this.deps.kevCatalog.fetchCveIds();
      this.kevFetchedAt = now.getTime();
    } catch (err) {
      result.errors.push(`Catálogo KEV: ${getErrorMessage(err)}`);
      return;
    }
    const changed = await this.deps.findings.markKev([...this.kevIds]);
    for (const finding of changed) {
      if (finding.status !== "open" && finding.status !== "acknowledged") continue;
      // Si todavía no se avisó, la alerta normal ya sale con la marca.
      if (!finding.notifiedAt) continue;
      if (pending.escalations.some((e) => e.finding.id === finding.id)) continue;
      pending.escalations.push({ finding, reason: "kev" });
    }
  }

  /** §8.2, modo `enrichment`: KEV, EPSS y la puntuación de OpenCTI para lo que se va a avisar. */
  private async enrich(
    settings: IVulnerabilitySettings,
    pending: PendingAlerts,
    now: Date,
    result: VulnCheckResult,
  ): Promise<Map<string, OpenCtiEnrichment>> {
    const empty = new Map<string, OpenCtiEnrichment>();
    const { openCti } = settings;
    if (!this.deps.openCti || !openCti.enabled || !openCti.url || !openCti.token) return empty;
    const all = [...pending.fresh, ...pending.initial, ...pending.escalations.map((e) => e.finding)];
    const cveIds = [...new Set(all.map((f) => f.cveId))];
    if (cveIds.length === 0) return empty;
    try {
      const data = await this.deps.openCti.enrich({ url: openCti.url, token: openCti.token, verifyTls: openCti.verifyTls }, cveIds);
      for (const finding of all) {
        const extra = data.get(finding.cveId);
        if (!extra) continue;
        await this.deps.findings.applyEnrichment(finding.id, {
          kev: extra.kev || undefined,
          epssScore: extra.epssScore,
          ...(extra.score !== null ? { score: extra.score } : {}),
        });
        finding.kev = finding.kev || extra.kev;
        finding.epssScore = extra.epssScore ?? finding.epssScore;
      }
      await this.deps.settings.recordOpenCtiSync(now);
      return data;
    } catch (err) {
      result.errors.push(`OpenCTI: ${getErrorMessage(err)}`);
      return empty;
    }
  }

  private async dispatch(
    settings: IVulnerabilitySettings,
    pending: PendingAlerts,
    enrichment: Map<string, OpenCtiEnrichment>,
    now: Date,
    result: VulnCheckResult,
  ): Promise<number> {
    if (pending.fresh.length + pending.initial.length + pending.escalations.length === 0) return 0;
    const recipients =
      settings.emailRecipientMode === "custom_list" ? settings.emailRecipients : await this.deps.defaultRecipients().catch(() => []);
    const monitorCache = new Map<string, IMonitor | null>();
    const componentCache = new Map<string, IMonitorComponent | null>();
    const monitorOf = async (id: string) => {
      if (!monitorCache.has(id)) monitorCache.set(id, await this.deps.monitors.findById(id));
      return monitorCache.get(id) ?? null;
    };
    const componentOf = async (id: string | null) => {
      if (!id) return null;
      if (!componentCache.has(id)) componentCache.set(id, await this.deps.components.findById(id));
      return componentCache.get(id) ?? null;
    };
    const targetsOf = async (findings: ICveFinding[]): Promise<CveAlertTarget[]> => {
      const out: CveAlertTarget[] = [];
      for (const id of [...new Set(findings.map((f) => f.monitorId))]) {
        const monitor = await monitorOf(id);
        if (monitor) out.push({ id: monitor.id, name: monitor.name, target: monitor.target ?? "", notificationIds: monitor.notificationIds ?? [] });
      }
      return out;
    };
    const infoOf = async (findings: ICveFinding[], escalation: Escalation | null): Promise<CveAlertInfo> => {
      const top = findings.reduce((a, b) => (b.score > a.score ? b : a));
      const affected: { name: string; version: string | null }[] = [];
      for (const f of findings) {
        const c = await componentOf(f.componentId);
        if (c && !affected.some((a) => a.name === c.name && a.version === c.version)) affected.push({ name: c.name, version: c.version });
      }
      const extra = enrichment.get(top.cveId);
      return {
        cveId: top.cveId,
        score: top.score,
        severity: severityOf(top.score),
        vector: top.vector,
        description: top.description,
        affected,
        kev: findings.some((f) => f.kev),
        epssScore: top.epssScore,
        openCtiScore: extra?.score != null && extra.score > top.score ? extra.score : null,
        backportPossible: findings.some((f) => f.backportPossible),
        nvdUrl: top.cveId.startsWith("EUVD-")
          ? `https://euvd.enisa.europa.eu/vulnerability/${top.cveId}`
          : `https://nvd.nist.gov/vuln/detail/${top.cveId}`,
        escalation,
      };
    };
    const send = async (alert: CveAlert): Promise<boolean> => {
      try {
        await this.deps.alertSender.send(alert, recipients);
        return true;
      } catch (err) {
        result.errors.push(`Alerta de ${alert.cve.cveId}: ${getErrorMessage(err)}`);
        return false;
      }
    };
    const groupBy = <T>(items: T[], key: (item: T) => string) => {
      const map = new Map<string, T[]>();
      for (const item of items) map.set(key(item), [...(map.get(key(item)) ?? []), item]);
      return map;
    };

    let sent = 0;
    // Una alerta por CVE con todos sus monitores.
    for (const findings of groupBy(pending.fresh, (f) => f.cveId).values()) {
      const ok = await send({ cve: await infoOf(findings, null), monitors: await targetsOf(findings), findingIds: findings.map((f) => f.id) });
      await this.deps.findings.markNotified(
        findings.map((f) => f.id),
        now,
      );
      if (ok) sent++;
    }
    // La carga inicial se resume por producto y versión (§5.2), para no inundar los canales.
    for (const findings of groupBy(pending.initial, (f) => f.componentId ?? f.id).values()) {
      const component = await componentOf(findings[0].componentId);
      const byCve = groupBy(findings, (f) => f.cveId);
      const cves = [...byCve.keys()].sort((a, b) => Math.max(...byCve.get(b)!.map((f) => f.score)) - Math.max(...byCve.get(a)!.map((f) => f.score)));
      const info = await infoOf(findings, null);
      const label = component ? `${component.name}${component.version ? ` ${component.version}` : ""}` : info.cveId;
      const monitors = await targetsOf(findings);
      const named = cves.slice(0, SUMMARY_MAX_CVES).join(", ") + (cves.length > SUMMARY_MAX_CVES ? ` y ${cves.length - SUMMARY_MAX_CVES} más` : "");
      info.cveId = named;
      info.description =
        `${label} en ${monitors.length} ${monitors.length === 1 ? "monitor" : "monitores"} tiene ${cves.length} ` +
        `${cves.length === 1 ? "CVE crítico conocido" : "CVEs críticos conocidos"}. El más grave: ${info.description}`;
      const ok = await send({ cve: info, monitors, findingIds: findings.map((f) => f.id) });
      await this.deps.findings.markNotified(
        findings.map((f) => f.id),
        now,
      );
      if (ok) sent++;
    }
    for (const [key, items] of groupBy(pending.escalations, (e) => `${e.finding.cveId}|${e.reason}`)) {
      const findings = items.map((e) => e.finding);
      const reason = key.split("|")[1] as Escalation;
      const ok = await send({ cve: await infoOf(findings, reason), monitors: await targetsOf(findings), findingIds: findings.map((f) => f.id) });
      await this.deps.findings.markEscalationNotified(
        findings.map((f) => f.id),
        now,
      );
      if (ok) sent++;
    }
    return sent;
  }
}

