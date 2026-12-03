// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Schema, Types, model } from "mongoose";

export interface MonitoringEngineSettingsDoc {
  degradedLatencyMs: number | null;
  acceleratedIntervalSeconds: number | null;
  flapThreshold: number | null;
  flapWindowSeconds: number | null;
  updatedById: Types.ObjectId;
  updatedAt: Date;
}

// Documento único (singleton) identificado por un _id fijo conocido — distinto del de
// TlsConfig (...001) y AppSmtpSettings (...002).
export const MONITORING_ENGINE_SETTINGS_SINGLETON_ID = "000000000000000000000003";

const monitoringEngineSettingsSchema = new Schema<MonitoringEngineSettingsDoc>(
  {
    degradedLatencyMs: { type: Number, default: null },
    acceleratedIntervalSeconds: { type: Number, default: null },
    flapThreshold: { type: Number, default: null },
    flapWindowSeconds: { type: Number, default: null },
    updatedById: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: { createdAt: false, updatedAt: true }, versionKey: false },
);

export const MonitoringEngineSettingsModel = model<MonitoringEngineSettingsDoc>(
  "MonitoringEngineSettings",
  monitoringEngineSettingsSchema,
);
