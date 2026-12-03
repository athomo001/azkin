// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Schema, Types, model } from "mongoose";
import {
  IReportScope,
  ReportFrequency,
  ReportRecipientMode,
} from "../../../../domain/entities/report-definition";

export interface ReportDefinitionDoc {
  createdBy: Types.ObjectId;
  name: string;
  enabled: boolean;
  frequency: ReportFrequency;
  scope: IReportScope[];
  hour: number;
  minute?: number;
  dayOfWeek?: number;
  dayOfMonth?: number;
  intervalDays?: number;
  startDate?: string;
  timezone?: string;
  recipientMode: ReportRecipientMode;
  recipientEmails: string[];
  nextRunAt: Date | null;
  lastSentAt: Date | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const reportScopeSchema = new Schema<IReportScope>(
  {
    type: { type: String, enum: ["all", "group", "monitor"], required: true },
    value: { type: String },
  },
  { _id: false },
);

const reportDefinitionSchema = new Schema<ReportDefinitionDoc>(
  {
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    name: { type: String, required: true, trim: true },
    enabled: { type: Boolean, required: true, default: true },
    frequency: { type: String, enum: ["daily", "weekly", "monthly", "interval"], required: true },
    scope: { type: [reportScopeSchema], required: true, default: [] },
    hour: { type: Number, required: true, min: 0, max: 23 },
    // minute/timezone opcionales en el schema para no romper documentos que no envían la zona horaria:
    // el repositorio aplica los defaults (0 / zona por defecto) al leer.
    minute: { type: Number, min: 0, max: 59, default: 0 },
    dayOfWeek: { type: Number, min: 0, max: 6 },
    dayOfMonth: { type: Number, min: 1, max: 31 },
    intervalDays: { type: Number, min: 1, max: 365 },
    startDate: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
    timezone: { type: String, trim: true },
    recipientMode: { type: String, enum: ["default_alert_email", "custom_list"], required: true },
    recipientEmails: { type: [String], required: true, default: [] },
    nextRunAt: { type: Date, default: null },
    lastSentAt: { type: Date, default: null },
    lastError: { type: String, default: null },
  },
  { timestamps: true, versionKey: false },
);

// Acelera `findEnabled()` y el filtro `nextRunAt <= ahora` que hace el tick del cron.
reportDefinitionSchema.index({ enabled: 1, nextRunAt: 1 });

export const ReportDefinitionModel = model<ReportDefinitionDoc>("ReportDefinition", reportDefinitionSchema);
