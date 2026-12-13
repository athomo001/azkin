// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { ComponentKind, ComponentStatus, IMonitorComponent } from "../../../domain/entities/monitor-component";

/** Alta de un componente (detectado o manual). */
export type NewMonitorComponent = Omit<
  IMonitorComponent,
  | "id"
  | "createdAt"
  | "updatedAt"
  | "versionHistory"
  | "missedRuns"
  | "versionDrift"
  | "confirmedAt"
  | "confirmedById"
  | "inheritFromMonitorId"
  | "cveCheckedCpe"
> &
  Partial<Pick<IMonitorComponent, "versionHistory" | "missedRuns" | "versionDrift" | "confirmedAt" | "confirmedById" | "inheritFromMonitorId">>;

/** Cambios sobre un componente existente. */
export type MonitorComponentPatch = Partial<Omit<IMonitorComponent, "id" | "monitorId" | "createdAt" | "updatedAt">>;

export interface MonitorComponentFilters {
  monitorIds?: string[];
  statuses?: ComponentStatus[];
  kinds?: ComponentKind[];
  /** Busca en nombre, vendor, producto y versión. */
  q?: string;
}

/** Lo que deja una corrida de detección, aplicado en una sola transacción. */
export interface ComponentChanges {
  inserts: NewMonitorComponent[];
  updates: { id: string; patch: MonitorComponentPatch }[];
}

/** Inventario de software de los monitores (spec 11 §4 y §6). */
export interface IMonitorComponentRepository {
  findById(id: string): Promise<IMonitorComponent | null>;
  findByMonitor(monitorId: string): Promise<IMonitorComponent[]>;
  find(filters?: MonitorComponentFilters): Promise<IMonitorComponent[]>;
  /** Componentes que se contrastan con los CVE: `auto` y `confirmed` (§4.1). */
  findMatchable(): Promise<IMonitorComponent[]>;
  /** Olvida qué CPE se revisó en los componentes del monitor: la próxima revisión repite su carga inicial (§5.2). */
  resetCveChecksByMonitor(monitorId: string): Promise<number>;
  /** Lanza `ConflictError` si el monitor ya tiene ese vendor, producto y versión. */
  create(data: NewMonitorComponent): Promise<IMonitorComponent>;
  /** Lanza `ConflictError` si el cambio choca con otro componente del monitor. */
  update(id: string, patch: MonitorComponentPatch): Promise<IMonitorComponent | null>;
  delete(id: string): Promise<boolean>;
  applyChanges(changes: ComponentChanges): Promise<void>;
  countByStatus(): Promise<Record<ComponentStatus, number>>;
}
