// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
// "monthly" e "interval" = cada X días.
export type ReportFrequency = "daily" | "weekly" | "monthly" | "interval";
export type ReportRecipientMode = "default_alert_email" | "custom_list";

export type ReportScopeType = "all" | "group" | "monitor";

export interface IReportScope {
  type: ReportScopeType;
  value?: string; // nombre de grupo o id de monitor; se omite si type === "all"
}
// Mismo shape que `IMaintenanceScope` / permisos de Viewer — se reutiliza el mismo
// concepto de alcance granular en vez de inventar uno nuevo.

/**
 * Entidad pura que representa una definición de informe periódico de disponibilidad.
 * A diferencia de `IAppSmtpSettings`/`IMonitoringEngineSettings` (singleton por instancia), este
 * módulo admite múltiples definiciones independientes — una por área/alcance — siguiendo el mismo
 * patrón de colección con CRUD propio que `IMaintenanceWindow`.
 */
export interface IReportDefinition {
  id: string;
  name: string; // ej. "Diario — Comercial", visible en la UI y en el asunto del correo
  enabled: boolean;
  frequency: ReportFrequency;
  scope: IReportScope[];
  hour: number; // 0-23, en `timezone` (antes: hora local del proceso — origen del bug de las 5 am)
  minute: number; // 0-59, en `timezone` — permite fijar la hora exacta
  dayOfWeek?: number; // 0-6 (0 = domingo), solo si frequency === "weekly"
  dayOfMonth?: number; // 1-31, solo si frequency === "monthly"; meses cortos usan su último día
  intervalDays?: number; // 1-365, solo si frequency === "interval"
  startDate?: string; // "YYYY-MM-DD" en `timezone`, ancla de frequency === "interval"
  timezone: string; // zona IANA (ej. "America/Lima") en la que se interpretan hora/día
  recipientMode: ReportRecipientMode;
  recipientEmails: string[]; // solo aplica si recipientMode === "custom_list"
  /** Si es true, adjunta los CVEs abiertos del alcance con score >= vulnerabilityMinScore. */
  includeVulnerabilities?: boolean;
  vulnerabilityMinScore?: number;
  // Próximo envío programado como instante absoluto (UTC). Se recalcula al crear/editar y tras
  // cada ejecución; el cron envía solo las definiciones con `nextRunAt <= ahora`.
  nextRunAt: Date | null;
  lastSentAt: Date | null;
  lastError: string | null; // último error de envío programado, visible en la UI
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}
