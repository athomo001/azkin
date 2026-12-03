// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { HydratedDocument, Types } from "mongoose";
import {
  CreateReportDefinitionData,
  IReportDefinitionRepository,
  UpdateReportDefinitionData,
} from "../../../../application/ports/repositories/report-definition-repository";
import { IReportDefinition } from "../../../../domain/entities/report-definition";
import { ReportDefinitionDoc, ReportDefinitionModel } from "../schemas/report-definition.schema";
import { toDomainId } from "../to-domain-id";

const MAX_ERROR_LENGTH = 500;

/**
 * Implementación Mongoose del repositorio de definiciones de informes (AZ-045).
 *
 * `defaultTimeZone` se aplica al LEER documentos creados antes de QA-002 (sin `timezone`): así
 * se siguen interpretando igual que antes (hora del proceso, o `AZKIN_TIMEZONE` si se configuró)
 * hasta que un Admin los vuelva a guardar desde la UI con su zona.
 */
export class MongooseReportDefinitionRepository implements IReportDefinitionRepository {
  constructor(private readonly defaultTimeZone: string = "UTC") {}

  async create(data: CreateReportDefinitionData): Promise<IReportDefinition> {
    const doc = await ReportDefinitionModel.create({
      createdBy: new Types.ObjectId(data.createdBy),
      name: data.name,
      enabled: data.enabled,
      frequency: data.frequency,
      scope: data.scope,
      hour: data.hour,
      minute: data.minute,
      dayOfWeek: data.dayOfWeek,
      dayOfMonth: data.dayOfMonth,
      intervalDays: data.intervalDays,
      startDate: data.startDate,
      timezone: data.timezone,
      recipientMode: data.recipientMode,
      recipientEmails: data.recipientEmails,
      nextRunAt: data.nextRunAt,
      lastSentAt: null,
      lastError: null,
    });
    return this.toDomain(doc);
  }

  async findAll(): Promise<IReportDefinition[]> {
    const docs = await ReportDefinitionModel.find({}).sort({ createdAt: -1 });
    return docs.map((doc) => this.toDomain(doc));
  }

  async findEnabled(): Promise<IReportDefinition[]> {
    const docs = await ReportDefinitionModel.find({ enabled: true });
    return docs.map((doc) => this.toDomain(doc));
  }

  async findById(id: string): Promise<IReportDefinition | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    const doc = await ReportDefinitionModel.findOne({ _id: id });
    return doc ? this.toDomain(doc) : null;
  }

  async update(id: string, data: UpdateReportDefinitionData): Promise<IReportDefinition | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    // Se descartan las claves `undefined` explícitamente: el controller arma el objeto con todas
    // las claves y no queremos depender del comportamiento de Mongoose ante `$set: { x: undefined }`.
    const $set = Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));
    const doc = await ReportDefinitionModel.findOneAndUpdate({ _id: id }, { $set }, { new: true });
    return doc ? this.toDomain(doc) : null;
  }

  async delete(id: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(id)) return false;
    const result = await ReportDefinitionModel.deleteOne({ _id: id });
    return result.deletedCount > 0;
  }

  async claimRun(id: string, expectedNextRunAt: Date, newNextRunAt: Date): Promise<boolean> {
    if (!Types.ObjectId.isValid(id)) return false;
    const result = await ReportDefinitionModel.updateOne(
      { _id: id, enabled: true, nextRunAt: expectedNextRunAt },
      { $set: { nextRunAt: newNextRunAt } },
    );
    return result.modifiedCount > 0;
  }

  async setNextRunAt(id: string, nextRunAt: Date | null): Promise<void> {
    if (!Types.ObjectId.isValid(id)) return;
    await ReportDefinitionModel.updateOne({ _id: id }, { $set: { nextRunAt } });
  }

  async markSent(id: string, sentAt: Date): Promise<void> {
    if (!Types.ObjectId.isValid(id)) return;
    await ReportDefinitionModel.updateOne({ _id: id }, { $set: { lastSentAt: sentAt, lastError: null } });
  }

  async markFailed(id: string, error: string): Promise<void> {
    if (!Types.ObjectId.isValid(id)) return;
    await ReportDefinitionModel.updateOne({ _id: id }, { $set: { lastError: error.slice(0, MAX_ERROR_LENGTH) } });
  }

  private toDomain(doc: HydratedDocument<ReportDefinitionDoc>): IReportDefinition {
    return {
      id: toDomainId(doc._id),
      createdBy: String(doc.createdBy),
      name: doc.name,
      enabled: doc.enabled,
      frequency: doc.frequency,
      scope: doc.scope,
      hour: doc.hour,
      minute: doc.minute ?? 0,
      dayOfWeek: doc.dayOfWeek,
      dayOfMonth: doc.dayOfMonth,
      intervalDays: doc.intervalDays,
      startDate: doc.startDate,
      timezone: doc.timezone || this.defaultTimeZone,
      recipientMode: doc.recipientMode,
      recipientEmails: doc.recipientEmails,
      nextRunAt: doc.nextRunAt ?? null,
      lastSentAt: doc.lastSentAt,
      lastError: doc.lastError ?? null,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }
}
