// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  DetectedComponent,
  GONE_AFTER_MISSED_RUNS,
  IMonitorComponent,
  VERSION_HISTORY_MAX,
  VersionHistoryEntry,
  initialComponentStatus,
} from "../../domain/entities/monitor-component";
import { ComponentChanges, MonitorComponentPatch, NewMonitorComponent } from "../ports/repositories/monitor-component-repository";

export interface ReconcileResult {
  changes: ComponentChanges;
  /** Componentes que pasaron a `gone`: sus hallazgos abiertos se resuelven (§3.5). */
  goneIds: string[];
  /** Componentes automáticos que cambiaron de versión: sus hallazgos se reevalúan (§3.5, F2). */
  versionChangedIds: string[];
}

/** Identidad del índice único de la tabla: NULL cuenta como vacío. */
function identityOf(c: { vendor: string | null; product: string; version: string | null }): string {
  return `${c.vendor ?? ""}\u0000${c.product}\u0000${c.version ?? ""}`;
}

function productOf(c: { vendor: string | null; product: string }): string {
  return `${c.vendor ?? ""}\u0000${c.product}`;
}

/** Los que carga o hereda el Admin no los toca la detección. */
function isDetected(component: IMonitorComponent): boolean {
  return component.source !== "manual" && component.source !== "inherited";
}

function pushHistory(history: VersionHistoryEntry[], entry: VersionHistoryEntry): VersionHistoryEntry[] {
  return [...history, entry].slice(-VERSION_HISTORY_MAX);
}

/**
 * Compara lo detectado en una corrida con el inventario guardado del monitor (spec 11 §3.5 y §4.1)
 * y devuelve los cambios a aplicar. No toca la base: el caso de uso los aplica en una transacción.
 *
 * Emparejamiento, en este orden: misma identidad (vendor, producto, versión); misma clave de
 * detección; y, si queda uno solo de cada lado, mismo vendor y producto (una librería que subió de
 * versión cambia de clave). Según el estado del guardado:
 *  - `auto` y `suggested`: toman la versión, el CPE y la evidencia nuevos; un cambio de versión
 *    queda en el historial y el estado se recalcula (§4.1).
 *  - `confirmed`: no cambian solos; si la versión detectada es otra queda `versionDrift` (§3.5).
 *  - `ignored`: sigue ignorado mientras dé la misma versión; con otra versión se sugiere de nuevo
 *    como componente aparte (§4.1).
 *  - `gone`: vuelve como si fuera nuevo.
 * Lo que no se vio suma una corrida perdida; `auto` y `suggested` pasan a `gone` a las 3.
 */
export function reconcileComponents(
  monitorId: string,
  existing: IMonitorComponent[],
  detectedInput: DetectedComponent[],
  now: Date,
): ReconcileResult {
  const result: ReconcileResult = { changes: { inserts: [], updates: [] }, goneIds: [], versionChangedIds: [] };

  // Dos detecciones con la misma identidad (dos slugs que NVD resolvió al mismo producto) son una.
  const seen = new Set<string>();
  const detected = detectedInput.filter((d) => {
    const key = identityOf(d);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const candidates = existing.filter(isDetected);
  const matchedExisting = new Set<string>();
  const pairs = new Map<DetectedComponent, IMonitorComponent>();

  const claim = (d: DetectedComponent, e: IMonitorComponent | undefined): void => {
    if (!e) return;
    pairs.set(d, e);
    matchedExisting.add(e.id);
  };
  const unmatched = (e: IMonitorComponent) => !matchedExisting.has(e.id);

  // 1) Misma identidad. Incluye los cargados a mano: si la detección ve lo mismo, no se duplica.
  for (const d of detected) {
    claim(d, existing.find((e) => unmatched(e) && identityOf(e) === identityOf(d)));
  }
  // 2) Misma clave de detección. Un ignorado con otra versión no se empareja: se sugiere aparte.
  for (const d of detected) {
    if (pairs.has(d)) continue;
    claim(
      d,
      candidates.find((e) => unmatched(e) && e.detectionKey !== null && e.detectionKey === d.detectionKey && e.status !== "ignored"),
    );
  }
  // 3) Mismo producto, solo si no hay ambigüedad de ninguno de los dos lados.
  for (const d of detected) {
    if (pairs.has(d)) continue;
    const sameProductDetected = detected.filter((o) => !pairs.has(o) && productOf(o) === productOf(d));
    const sameProductExisting = candidates.filter((e) => unmatched(e) && e.status !== "ignored" && productOf(e) === productOf(d));
    if (sameProductDetected.length === 1 && sameProductExisting.length === 1) claim(d, sameProductExisting[0]);
  }

  for (const d of detected) {
    const e = pairs.get(d);
    if (!e) {
      result.changes.inserts.push(toNewComponent(monitorId, d, now));
      continue;
    }
    const patch = patchForMatch(e, d, now);
    if (patch.version !== undefined && (e.status === "auto" || e.status === "suggested")) result.versionChangedIds.push(e.id);
    result.changes.updates.push({ id: e.id, patch });
  }

  for (const e of candidates) {
    if (matchedExisting.has(e.id) || e.status === "gone") continue;
    const missedRuns = e.missedRuns + 1;
    if ((e.status === "auto" || e.status === "suggested") && missedRuns >= GONE_AFTER_MISSED_RUNS) {
      result.changes.updates.push({ id: e.id, patch: { missedRuns, status: "gone" } });
      result.goneIds.push(e.id);
    } else {
      result.changes.updates.push({ id: e.id, patch: { missedRuns } });
    }
  }
  return result;
}

function toNewComponent(monitorId: string, d: DetectedComponent, now: Date): NewMonitorComponent {
  return {
    monitorId,
    kind: d.kind,
    name: d.name,
    vendor: d.vendor,
    product: d.product,
    version: d.version,
    versionConfidence: d.versionConfidence,
    cpe: d.cpe,
    status: initialComponentStatus(d),
    source: d.source,
    ruleId: d.ruleId,
    detectionKey: d.detectionKey,
    evidence: d.evidence,
    osContext: d.osContext,
    matchOs: d.matchOs,
    firstSeenAt: now,
    lastSeenAt: now,
  };
}

function patchForMatch(e: IMonitorComponent, d: DetectedComponent, now: Date): MonitorComponentPatch {
  const seenAgain: MonitorComponentPatch = {
    lastSeenAt: now,
    missedRuns: 0,
    evidence: d.evidence,
    osContext: d.osContext,
  };
  if (e.detectionKey === null && isDetected(e)) seenAgain.detectionKey = d.detectionKey;
  const sameVersion = (e.version ?? null) === (d.version ?? null);

  switch (e.status) {
    case "confirmed": {
      if (sameVersion || d.version === null) return { ...seenAgain, versionDrift: null };
      const detectedAt = e.versionDrift?.detectedVersion === d.version ? e.versionDrift.detectedAt : now;
      return { ...seenAgain, versionDrift: { detectedVersion: d.version, detectedAt } };
    }
    case "ignored":
      // Solo llega aquí con la misma identidad (paso 1): sigue ignorado.
      return seenAgain;
    case "gone":
      return {
        ...seenAgain,
        ...detectionFields(d),
        status: initialComponentStatus(d),
        firstSeenAt: now,
        versionDrift: null,
      };
    case "auto":
    case "suggested": {
      if (!isDetected(e)) return seenAgain;
      const patch: MonitorComponentPatch = { ...seenAgain, ...detectionFields(d), status: initialComponentStatus(d) };
      if (sameVersion) {
        delete patch.version;
      } else {
        const lastTo = e.versionHistory.at(-1)?.to ?? e.firstSeenAt;
        patch.versionHistory = pushHistory(e.versionHistory, { version: e.version, from: lastTo, to: now });
      }
      return patch;
    }
  }
}

/** Lo que la detección define de un componente automático. `matchOs` no: lo puede cambiar el Admin (§4.3). */
function detectionFields(d: DetectedComponent): MonitorComponentPatch {
  return {
    kind: d.kind,
    name: d.name,
    vendor: d.vendor,
    product: d.product,
    version: d.version,
    versionConfidence: d.versionConfidence,
    cpe: d.cpe,
    source: d.source,
    ruleId: d.ruleId,
    detectionKey: d.detectionKey,
  };
}
