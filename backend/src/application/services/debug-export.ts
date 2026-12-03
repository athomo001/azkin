// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IMonitorDebugTrace } from "../../domain/entities/monitor-debug-trace";

export type DebugExportFormat = "json" | "ndjson" | "csv";

export function isDebugExportFormat(value: unknown): value is DebugExportFormat {
  return value === "json" || value === "ndjson" || value === "csv";
}

export interface DebugExportMeta {
  exportedAt: string;
  azkinVersion: string;
  exportedBy: string;
  from: string | null;
  to: string | null;
  monitors: { id: string; name: string }[];
  traceCount: number;
  includeBody: boolean;
  note: string;
}

export const DEBUG_EXPORT_NOTE =
  "Datos sensibles enmascarados: cabeceras con credenciales, user:pass@ de las URLs y credenciales SNMP nunca se guardan en claro.";

/** Tamaño medio estimado de una traza exportada, para avisar antes de exportaciones grandes. */
export const ESTIMATED_TRACE_BYTES = { withBody: 3_500, withoutBody: 1_400 };
/** A partir de cuántas trazas la UI avisa del tamaño estimado antes de empezar. */
export const LARGE_EXPORT_THRESHOLD = 200_000;

/** Copia exportable de una traza; sin `includeBody` se omite el fragmento de respuesta HTTP. */
export function toExportTrace(trace: IMonitorDebugTrace, includeBody: boolean): Record<string, unknown> {
  const detail = trace.result.detail ? { ...trace.result.detail } : null;
  if (detail && !includeBody) delete detail.body;
  return {
    ...trace,
    timestamp: new Date(trace.timestamp).toISOString(),
    result: { ...trace.result, detail },
  };
}

export const CSV_COLUMNS = [
  "timestamp",
  "trigger",
  "status",
  "errorCode",
  "message",
  "ping_ms",
  "dns_ms",
  "ttfb_ms",
  "total_ms",
  "http_status",
  "connections_open",
  "retry_attempt",
  "reason",
  "would_notify",
  "suppressed_by",
  "rule",
] as const;

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  // Misma defensa que el export de eventos (AZ-059): una celda no puede empezar como fórmula.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Una fila por chequeo (para Excel / Google Sheets). */
export function toCsvRow(trace: IMonitorDebugTrace): string {
  const detail = (trace.result.detail ?? {}) as Record<string, unknown>;
  const stages = (detail.stages ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const response = (detail.response ?? {}) as Record<string, unknown>;
  const conns = (detail.connectionsBefore ?? {}) as Record<string, unknown>;
  const cells = [
    new Date(trace.timestamp).toISOString(),
    trace.trigger,
    trace.decision.status,
    trace.result.errorCode,
    trace.result.msg,
    trace.result.ping,
    stages.dns?.ms,
    response.ttfbMs,
    response.totalMs,
    detail.httpStatus,
    conns.connected,
    trace.context.retryAttempt,
    trace.context.reason,
    trace.alert.wouldNotify,
    trace.alert.suppressedBy,
    trace.decision.rule,
  ];
  return cells.map(csvCell).join(",");
}

/** Cabecera del CSV: comentarios con los metadatos de la exportación y luego los nombres de columna. */
export function csvHeader(meta: DebugExportMeta): string {
  const lines = [
    `# Azkin — exportación de trazas de debug`,
    `# exportado: ${meta.exportedAt} · por: ${meta.exportedBy} · versión: ${meta.azkinVersion}`,
    `# rango: ${meta.from ?? "inicio"} → ${meta.to ?? "ahora"} · monitores: ${meta.monitors.map((m) => m.name).join(", ")}`,
    `# ${meta.note}`,
    CSV_COLUMNS.join(","),
  ];
  return lines.join("\n") + "\n";
}

export function safeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "monitor";
}
