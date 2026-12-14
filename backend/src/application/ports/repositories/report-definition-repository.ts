// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  IReportDefinition,
  IReportScope,
  ReportFrequency,
  ReportRecipientMode,
} from "../../../domain/entities/report-definition";

export interface CreateReportDefinitionData {
  createdBy: string;
  name: string;
  enabled: boolean;
  frequency: ReportFrequency;
  scope: IReportScope[];
  hour: number;
  minute: number;
  dayOfWeek?: number;
  dayOfMonth?: number;
  intervalDays?: number;
  startDate?: string;
  timezone: string;
  recipientMode: ReportRecipientMode;
  recipientEmails: string[];
  includeVulnerabilities?: boolean;
  vulnerabilityMinScore?: number;
  nextRunAt: Date | null;
}

export interface UpdateReportDefinitionData {
  name?: string;
  enabled?: boolean;
  frequency?: ReportFrequency;
  scope?: IReportScope[];
  hour?: number;
  minute?: number;
  dayOfWeek?: number;
  dayOfMonth?: number;
  intervalDays?: number;
  startDate?: string;
  timezone?: string;
  recipientMode?: ReportRecipientMode;
  recipientEmails?: string[];
  includeVulnerabilities?: boolean;
  vulnerabilityMinScore?: number;
  nextRunAt?: Date | null;
}

/**
 * Puerto (interfaz) para el repositorio de definiciones de informes periódicos.
 * Sin aislamiento por tenant entre Admins (mismo criterio que Mantenimiento/notificaciones):
 * todas las definiciones son un único pool global, visibles y editables por cualquier Admin.
 */
export interface IReportDefinitionRepository {
  create(data: CreateReportDefinitionData): Promise<IReportDefinition>;
  findAll(): Promise<IReportDefinition[]>;
  findEnabled(): Promise<IReportDefinition[]>;
  findById(id: string): Promise<IReportDefinition | null>;
  update(id: string, data: UpdateReportDefinitionData): Promise<IReportDefinition | null>;
  delete(id: string): Promise<boolean>;
  /**
   * Reclama atómicamente la ejecución programada: solo si `nextRunAt` sigue valiendo
   * `expectedNextRunAt`, lo reemplaza por `newNextRunAt` y devuelve true. Evita doble envío si
   * dos ticks (o dos réplicas del backend) evalúan la misma definición a la vez.
   */
  claimRun(id: string, expectedNextRunAt: Date, newNextRunAt: Date): Promise<boolean>;
  /** Fija `nextRunAt` sin reclamar (definiciones heredadas sin `nextRunAt`, o envíos vencidos). */
  setNextRunAt(id: string, nextRunAt: Date | null): Promise<void>;
  /** Registra el envío programado más reciente y limpia el último error. */
  markSent(id: string, sentAt: Date): Promise<void>;
  /** Registra el error del último intento de envío programado. */
  markFailed(id: string, error: string): Promise<void>;
}
