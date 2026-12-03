// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Schema, Types, model } from "mongoose";

export interface AuditLogDoc {
  actorId: Types.ObjectId | null;
  action: string;
  targetType: string;
  targetIds: string[];
  metadata: Record<string, unknown>;
  createdAt: Date;
}

const auditLogSchema = new Schema<AuditLogDoc>(
  {
    // Opcional: un LOGIN_FAILED con un identificador que no existe no tiene usuario al cual referenciar.
    actorId: { type: Schema.Types.ObjectId, ref: "User", required: false, default: null, index: true },
    action: { type: String, required: true, index: true },
    targetType: { type: String, required: true },
    targetIds: { type: [String], default: [] },
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

// Purga por antigüedad (QA-051).
auditLogSchema.index({ createdAt: 1 });

// Consulta del notificador: último aviso de incidente de un monitor en un canal (findLastIncidentAlert).
auditLogSchema.index({ "metadata.monitorId": 1, targetIds: 1, createdAt: -1 });

export const AuditLogModel = model<AuditLogDoc>("AuditLog", auditLogSchema);
