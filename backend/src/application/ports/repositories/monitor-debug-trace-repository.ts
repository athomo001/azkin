// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IMonitorDebugTrace } from "../../../domain/entities/monitor-debug-trace";

export interface DebugTraceRange {
  from?: Date;
  to?: Date;
}

export interface ListDebugTracesQuery extends DebugTraceRange {
  limit: number;
  /** Paginación hacia atrás: solo trazas anteriores a esta fecha. */
  before?: Date;
}

/** QA-036: trazas del modo debug (colección `monitor_debug_traces`, TTL 15 días). */
export interface IMonitorDebugTraceRepository {
  save(trace: IMonitorDebugTrace): Promise<void>;
  /** Más recientes primero. */
  list(monitorId: string, query: ListDebugTracesQuery): Promise<IMonitorDebugTrace[]>;
  /** Más antiguas primero, sin cargar todo en memoria (exportación en streaming). */
  stream(monitorId: string, range: DebugTraceRange): AsyncIterable<IMonitorDebugTrace>;
  /** `monitorId` null = todas las trazas. */
  count(monitorId: string | null, range?: DebugTraceRange): Promise<number>;
  /** Borra y devuelve la cantidad borrada. `monitorId` null = todas. */
  deleteRange(monitorId: string | null, range?: DebugTraceRange): Promise<number>;
}

/** Retención y tope de trazas (decididos en spec/08 QA-036). */
export const DEBUG_TRACE_TTL_DAYS = 15;
export const DEBUG_TRACE_MAX_PER_MONITOR = 100_000;
