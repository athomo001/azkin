// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  CreateReportDefinitionData,
  IReportDefinitionRepository,
  UpdateReportDefinitionData,
} from "../../../../application/ports/repositories/report-definition-repository";
import {
  IReportDefinition,
  IReportScope,
  ReportFrequency,
  ReportRecipientMode,
} from "../../../../domain/entities/report-definition";
import { fromBool, fromJson, fromMs, fromMsRequired, toBool, toJson, toMs } from "../convert";
import { newId, normalizeId, requireId } from "../ids";
import { SqliteDb } from "../sqlite-db";
import { setClause, SqlValue } from "./update-set";

const MAX_ERROR_LENGTH = 500;

interface ReportDefinitionRow {
  id: string;
  created_by: string;
  name: string;
  enabled: number;
  frequency: ReportFrequency;
  scope: string;
  hour: number;
  minute: number | null;
  day_of_week: number | null;
  day_of_month: number | null;
  interval_days: number | null;
  start_date: string | null;
  timezone: string | null;
  recipient_mode: ReportRecipientMode;
  recipient_emails: string;
  include_vulnerabilities: number;
  vulnerability_min_score: number;
  next_run_at: number | null;
  last_sent_at: number | null;
  last_error: string | null;
  created_at: number;
  updated_at: number;
}

/**
 * `defaultTimeZone` se aplica al LEER filas sin `timezone` (definiciones migradas de antes de
 * que existiera el campo), igual que la implementación Mongo.
 */
export class SqliteReportDefinitionRepository implements IReportDefinitionRepository {
  constructor(
    private readonly db: SqliteDb,
    private readonly defaultTimeZone: string = "UTC",
    private readonly now: () => number = Date.now,
  ) {}

  async create(data: CreateReportDefinitionData): Promise<IReportDefinition> {
    const now = this.now();
    const row = this.db.get<ReportDefinitionRow>(
      `INSERT INTO report_definitions (id, created_by, name, enabled, frequency, scope, hour, minute, day_of_week, day_of_month,
         interval_days, start_date, timezone, recipient_mode, recipient_emails, include_vulnerabilities, vulnerability_min_score, next_run_at, created_at, updated_at)
       VALUES (:id, :createdBy, :name, :enabled, :frequency, :scope, :hour, :minute, :dayOfWeek, :dayOfMonth,
         :intervalDays, :startDate, :timezone, :recipientMode, :recipientEmails, :includeVulns, :vulnMinScore, :nextRunAt, :now, :now)
       RETURNING *`,
      {
        id: newId(now),
        createdBy: requireId(data.createdBy, "createdBy"),
        name: data.name.trim(),
        enabled: toBool(data.enabled),
        frequency: data.frequency,
        scope: toJson(cleanScope(data.scope)),
        hour: data.hour,
        minute: data.minute ?? 0,
        dayOfWeek: data.dayOfWeek ?? null,
        dayOfMonth: data.dayOfMonth ?? null,
        intervalDays: data.intervalDays ?? null,
        startDate: data.startDate ?? null,
        timezone: data.timezone?.trim() ?? null,
        recipientMode: data.recipientMode,
        recipientEmails: toJson(data.recipientEmails),
        includeVulns: toBool(data.includeVulnerabilities ?? false),
        vulnMinScore: data.vulnerabilityMinScore ?? 6,
        nextRunAt: toMs(data.nextRunAt),
        now,
      },
    );
    return this.toDomain(row!);
  }

  async findAll(): Promise<IReportDefinition[]> {
    return this.db
      .all<ReportDefinitionRow>("SELECT * FROM report_definitions ORDER BY created_at DESC, rowid DESC")
      .map((row) => this.toDomain(row));
  }

  async findEnabled(): Promise<IReportDefinition[]> {
    return this.db
      .all<ReportDefinitionRow>("SELECT * FROM report_definitions WHERE enabled = 1 ORDER BY rowid")
      .map((row) => this.toDomain(row));
  }

  async findById(id: string): Promise<IReportDefinition | null> {
    const key = normalizeId(id);
    if (!key) return null;
    const row = this.db.get<ReportDefinitionRow>("SELECT * FROM report_definitions WHERE id = ?", [key]);
    return row ? this.toDomain(row) : null;
  }

  async update(id: string, data: UpdateReportDefinitionData): Promise<IReportDefinition | null> {
    const key = normalizeId(id);
    if (!key) return null;
    const values: Record<string, SqlValue | undefined> = {
      name: data.name?.trim(),
      enabled: data.enabled === undefined ? undefined : toBool(data.enabled),
      frequency: data.frequency,
      scope: data.scope ? toJson(cleanScope(data.scope)) : undefined,
      hour: data.hour,
      minute: data.minute,
      day_of_week: data.dayOfWeek,
      day_of_month: data.dayOfMonth,
      interval_days: data.intervalDays,
      start_date: data.startDate,
      timezone: data.timezone?.trim(),
      recipient_mode: data.recipientMode,
      recipient_emails: data.recipientEmails ? toJson(data.recipientEmails) : undefined,
      include_vulnerabilities: data.includeVulnerabilities === undefined ? undefined : toBool(data.includeVulnerabilities),
      vulnerability_min_score: data.vulnerabilityMinScore,
      next_run_at: data.nextRunAt === undefined ? undefined : toMs(data.nextRunAt),
      updated_at: this.now(),
    };
    const set = setClause(values);
    const row = this.db.get<ReportDefinitionRow>(`UPDATE report_definitions SET ${set.sql} WHERE id = ? RETURNING *`, [...set.params, key]);
    return row ? this.toDomain(row) : null;
  }

  async delete(id: string): Promise<boolean> {
    const key = normalizeId(id);
    if (!key) return false;
    return this.db.run("DELETE FROM report_definitions WHERE id = ?", [key]).changes > 0;
  }

  async claimRun(id: string, expectedNextRunAt: Date, newNextRunAt: Date): Promise<boolean> {
    const key = normalizeId(id);
    if (!key) return false;
    // UPDATE condicional: de dos ticks que evalúan la misma definición, solo uno la reclama.
    return this.db.run(
      "UPDATE report_definitions SET next_run_at = ?, updated_at = ? WHERE id = ? AND enabled = 1 AND next_run_at = ?",
      [newNextRunAt.getTime(), this.now(), key, expectedNextRunAt.getTime()],
    ).changes > 0;
  }

  async setNextRunAt(id: string, nextRunAt: Date | null): Promise<void> {
    this.updateById(id, { next_run_at: toMs(nextRunAt) });
  }

  async markSent(id: string, sentAt: Date): Promise<void> {
    this.updateById(id, { last_sent_at: sentAt.getTime(), last_error: null });
  }

  async markFailed(id: string, error: string): Promise<void> {
    this.updateById(id, { last_error: error.slice(0, MAX_ERROR_LENGTH) });
  }

  private updateById(id: string, values: Record<string, SqlValue>): void {
    const key = normalizeId(id);
    if (!key) return;
    const set = setClause({ ...values, updated_at: this.now() });
    this.db.run(`UPDATE report_definitions SET ${set.sql} WHERE id = ?`, [...set.params, key]);
  }

  private toDomain(row: ReportDefinitionRow): IReportDefinition {
    return {
      id: row.id,
      createdBy: row.created_by,
      name: row.name,
      enabled: fromBool(row.enabled),
      frequency: row.frequency,
      scope: fromJson<IReportScope[]>(row.scope, []),
      hour: row.hour,
      minute: row.minute ?? 0,
      dayOfWeek: row.day_of_week ?? undefined,
      dayOfMonth: row.day_of_month ?? undefined,
      intervalDays: row.interval_days ?? undefined,
      startDate: row.start_date ?? undefined,
      timezone: row.timezone || this.defaultTimeZone,
      recipientMode: row.recipient_mode,
      recipientEmails: fromJson<string[]>(row.recipient_emails, []),
      includeVulnerabilities: fromBool(row.include_vulnerabilities),
      vulnerabilityMinScore: row.vulnerability_min_score ?? 6,
      nextRunAt: fromMs(row.next_run_at),
      lastSentAt: fromMs(row.last_sent_at),
      lastError: row.last_error,
      createdAt: fromMsRequired(row.created_at),
      updatedAt: fromMsRequired(row.updated_at),
    };
  }
}

function cleanScope(scope: IReportScope[]): IReportScope[] {
  return scope.map((s) => (s.value === undefined ? { type: s.type } : { type: s.type, value: s.value }));
}
