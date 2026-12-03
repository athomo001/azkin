// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Schema, Types, model } from "mongoose";

export interface HeartbeatDoc {
  timestamp: Date;
  monitorId: Types.ObjectId;
  status: number;
  ping: number | null;
  msg: string | null;
  certExpiry?: number | null;
  certExpiryAt?: Date | null;
  domainExpiry?: number | null;
  isLocalNetworkDown?: boolean;
  debug?: boolean;
  errorCode?: string | null;
}

const THIRTY_DAYS_IN_SECONDS = 60 * 60 * 24 * 30;

const heartbeatSchema = new Schema<HeartbeatDoc>(
  {
    timestamp: { type: Date, required: true },
    monitorId: { type: Schema.Types.ObjectId, ref: "Monitor", required: true },
    status: { type: Number, enum: [0, 1, 2, 3, 4], required: true },
    ping: { type: Number, default: null },
    msg: { type: String, default: null },
    certExpiry: { type: Number, default: null },
    certExpiryAt: { type: Date, default: null },
    domainExpiry: { type: Number, default: null },
    isLocalNetworkDown: { type: Boolean, default: false },
    // QA-036: beat de un monitor en modo debug (fuera del uptime y de los informes).
    debug: { type: Boolean, default: false },
    // QA-035: tipo de fallo estructurado (ver application/services/check-error-code.ts).
    errorCode: { type: String, default: null },
  },
  {
    timeseries: {
      timeField: "timestamp",
      metaField: "monitorId",
      granularity: "minutes",
    },
    expireAfterSeconds: THIRTY_DAYS_IN_SECONDS, // MongoDB purga solo (sin DELETE en caliente)
    versionKey: false,
  },
);

// Acelera GET /monitor/:id/history y las agregaciones de resumen.
heartbeatSchema.index({ monitorId: 1, timestamp: -1 });

export const HeartbeatModel = model<HeartbeatDoc>("Heartbeat", heartbeatSchema);
