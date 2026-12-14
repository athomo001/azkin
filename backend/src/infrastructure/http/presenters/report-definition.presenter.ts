// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IReportDefinition } from "../../../domain/entities/report-definition";

export function toReportDefinitionResponse(definition: IReportDefinition) {
  return {
    id: definition.id,
    name: definition.name,
    enabled: definition.enabled,
    frequency: definition.frequency,
    scope: definition.scope,
    hour: definition.hour,
    minute: definition.minute,
    dayOfWeek: definition.dayOfWeek ?? null,
    dayOfMonth: definition.dayOfMonth ?? null,
    intervalDays: definition.intervalDays ?? null,
    startDate: definition.startDate ?? null,
    timezone: definition.timezone,
    recipientMode: definition.recipientMode,
    recipientEmails: definition.recipientEmails,
    // Solo se serializa cuando está activo para no romper el fixture de contrato 1.6.0.
    includeVulnerabilities: definition.includeVulnerabilities ? true : undefined,
    vulnerabilityMinScore: definition.includeVulnerabilities ? (definition.vulnerabilityMinScore ?? 6) : undefined,
    nextRunAt: definition.nextRunAt ? definition.nextRunAt.toISOString() : null,
    lastSentAt: definition.lastSentAt ? definition.lastSentAt.toISOString() : null,
    lastError: definition.lastError,
    createdAt: definition.createdAt.toISOString(),
    updatedAt: definition.updatedAt.toISOString(),
  };
}
