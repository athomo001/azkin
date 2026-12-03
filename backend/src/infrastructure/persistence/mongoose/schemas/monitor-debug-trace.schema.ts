// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Schema, Types, model } from "mongoose";
import { DEBUG_TRACE_TTL_DAYS } from "../../../../application/ports/repositories/monitor-debug-trace-repository";

export interface MonitorDebugTraceDoc {
  monitorId: Types.ObjectId;
  timestamp: Date;
  trigger: string;
  durationMs: number;
  context: Record<string, unknown>;
  result: Record<string, unknown>;
  network: Record<string, unknown>;
  decision: Record<string, unknown>;
  alert: Record<string, unknown>;
}

/**
 * QA-036: colección propia del modo debug (nunca `heartbeats`). TTL de 15 días sobre `timestamp`;
 * el tope de 100.000 trazas por monitor lo aplica el repositorio.
 */
const monitorDebugTraceSchema = new Schema<MonitorDebugTraceDoc>(
  {
    monitorId: { type: Schema.Types.ObjectId, ref: "Monitor", required: true },
    timestamp: { type: Date, required: true },
    trigger: { type: String, required: true },
    durationMs: { type: Number, required: true },
    context: { type: Schema.Types.Mixed, default: {} },
    result: { type: Schema.Types.Mixed, default: {} },
    network: { type: Schema.Types.Mixed, default: {} },
    decision: { type: Schema.Types.Mixed, default: {} },
    alert: { type: Schema.Types.Mixed, default: {} },
  },
  { collection: "monitor_debug_traces", versionKey: false },
);

monitorDebugTraceSchema.index({ monitorId: 1, timestamp: -1 });
monitorDebugTraceSchema.index({ timestamp: 1 }, { expireAfterSeconds: DEBUG_TRACE_TTL_DAYS * 24 * 60 * 60 });

export const MonitorDebugTraceModel = model<MonitorDebugTraceDoc>("MonitorDebugTrace", monitorDebugTraceSchema);
