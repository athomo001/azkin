// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { ReportFrequency } from "../../domain/entities/report-definition";
import { CveFindingStatus } from "../../domain/entities/cve-finding";

export interface ReportVulnerabilityRow {
  cveId: string;
  euvdId: string | null;
  score: number;
  kev: boolean;
  monitorId: string;
  monitorName: string;
  monitorGroup: string | null;
  componentName: string | null;
  componentVersion: string | null;
  status: CveFindingStatus;
}

export interface ReportVulnerabilitySection {
  minScore: number;
  totalOpen: number;
  affectedMonitorsCount: number;
  kevCount: number;
  items: ReportVulnerabilityRow[];
}

export interface ReportMonitorRow {
  monitorId: string;
  monitorName: string;
  group: string | null;
  incidents: number;
  downtimeSeconds: number;
  uptimeRatio: number;
}

export interface ReportKpi {
  current: number;
  previous: number;
  delta: number;
}

/**
 * DTO puro producido por `GenerateReportDataUseCase` y consumido tanto por
 * `IReportPdfRenderer` como por el cuerpo HTML del correo — sin I/O, sin dependencias de
 * infraestructura.
 */
export interface IReportData {
  definitionName: string;
  frequency: ReportFrequency;
  timezone: string; // zona IANA en que se imprimen las fechas del informe
  from: Date;
  to: Date;
  previousFrom: Date;
  previousTo: Date;
  monitorRows: ReportMonitorRow[]; // detalle completo, orden alfabético
  topOffenders: ReportMonitorRow[]; // top N por downtime desc
  otherOffendersCount: number;
  otherOffendersDowntimeSeconds: number;
  zeroIncidentMonitors: ReportMonitorRow[];
  kpis: {
    uptimeRatio: ReportKpi;
    totalIncidents: ReportKpi;
    totalDowntimeSeconds: ReportKpi;
  };
  bestMonitor: ReportMonitorRow | null;
  worstMonitor: ReportMonitorRow | null;
  vulnerabilities?: ReportVulnerabilitySection;
}
