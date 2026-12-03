// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { HydratedDocument, Types } from "mongoose";
import {
  CreateMonitorData,
  IMonitorRepository,
  UpdateMonitorData,
} from "../../../../application/ports/repositories/monitor-repository";
import { IMonitor } from "../../../../domain/entities/monitor";
import { MonitorDoc, MonitorModel } from "../schemas/monitor.schema";
import { toDomainId } from "../to-domain-id";
import { PLAINTEXT_SECRETS, StoredSecrets } from "../stored-secrets";

export class MongooseMonitorRepository implements IMonitorRepository {
  constructor(private readonly secrets: StoredSecrets = PLAINTEXT_SECRETS) {}

  async create(data: CreateMonitorData): Promise<IMonitor> {
    const doc = await MonitorModel.create({
      userId: new Types.ObjectId(data.userId),
      name: data.name,
      type: data.type,
      target: data.target,
      port: data.port,
      portProtocol: data.portProtocol,
      interval: data.interval,
      retries: data.retries,
      retryInterval: data.retryInterval,
      group: data.group,
      tags: data.tags,
      isActive: true,
      notificationIds: (data.notificationIds ?? []).map((nid) => new Types.ObjectId(nid)),
      pushToken: data.pushToken,
      keyword: data.keyword,
      keywordMethod: data.keywordMethod,
      dnsResolver: data.dnsResolver,
      dnsRecordType: data.dnsRecordType,
      
      // SNMP fields mapping
      snmpVersion: data.snmpVersion,
      snmpCommunity: this.secrets.sealMonitorFields({ snmpCommunity: data.snmpCommunity }).snmpCommunity,
      snmpPort: data.snmpPort,
      snmpOid: data.snmpOid,
      snmpV3Username: data.snmpV3Username,
      snmpV3AuthProtocol: data.snmpV3AuthProtocol,
      snmpV3AuthKey: this.secrets.sealMonitorFields({ snmpV3AuthKey: data.snmpV3AuthKey }).snmpV3AuthKey,
      snmpV3PrivProtocol: data.snmpV3PrivProtocol,
      snmpV3PrivKey: this.secrets.sealMonitorFields({ snmpV3PrivKey: data.snmpV3PrivKey }).snmpV3PrivKey,

      headers: data.headers ? new Map(Object.entries(this.secrets.sealHeaders(data.headers))) : new Map(),
      userAgent: data.userAgent,
      ignoreTls: data.ignoreTls,
      sameHostAsAzkin: data.sameHostAsAzkin,
      integrityEnabled: data.integrityEnabled,
      integrityProfile: data.integrityProfile,
      integrityIgnoredCssSelectors: data.integrityIgnoredCssSelectors,
      integrityVisualMasks: data.integrityVisualMasks,
      integrityAllowedScripts: data.integrityAllowedScripts,
      integrityThreshold: data.integrityThreshold,
      importedFromFederatedInstanceId: data.importedFromFederatedInstanceId
        ? new Types.ObjectId(data.importedFromFederatedInstanceId)
        : null,
    });
    return this.toDomain(doc);
  }

  async findAll(): Promise<IMonitor[]> {
    const docs = await MonitorModel.find({});
    return docs.map((doc) => this.toDomain(doc));
  }

  async findById(id: string): Promise<IMonitor | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    const doc = await MonitorModel.findOne({ _id: id });
    return doc ? this.toDomain(doc) : null;
  }

  async findByPushToken(pushToken: string): Promise<IMonitor | null> {
    if (!pushToken) return null;
    const doc = await MonitorModel.findOne({ pushToken, type: "push" });
    return doc ? this.toDomain(doc) : null;
  }

  async findInDebug(): Promise<IMonitor[]> {
    const docs = await MonitorModel.find({ debugMode: true });
    return docs.map((doc) => this.toDomain(doc));
  }

  async update(id: string, data: UpdateMonitorData): Promise<IMonitor | null> {
    if (!Types.ObjectId.isValid(id)) return null;

    const { notificationIds, headers, ...rest } = data;
    const updateObj: Partial<MonitorDoc> = this.secrets.sealMonitorFields({ ...rest } as Record<string, unknown>) as Partial<MonitorDoc>;
    if (notificationIds) {
      updateObj.notificationIds = notificationIds.map((nid) => new Types.ObjectId(nid));
    }
    if (headers) {
      updateObj.headers = new Map(Object.entries(this.secrets.sealHeaders(headers)));
    }

    const doc = await MonitorModel.findOneAndUpdate({ _id: id }, updateObj, { new: true });
    return doc ? this.toDomain(doc) : null;
  }

  async delete(id: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(id)) return false;
    const result = await MonitorModel.deleteOne({ _id: id });
    return result.deletedCount > 0;
  }

  async deleteMany(ids: string[]): Promise<number> {
    const validIds = ids.filter((id) => Types.ObjectId.isValid(id));
    if (validIds.length === 0) return 0;
    const result = await MonitorModel.deleteMany({ _id: { $in: validIds } });
    return result.deletedCount ?? 0;
  }

  async deleteAll(): Promise<number> {
    const result = await MonitorModel.deleteMany({});
    return result.deletedCount ?? 0;
  }

  async findAllActive(): Promise<IMonitor[]> {
    const docs = await MonitorModel.find({ isActive: true });
    return docs.map((doc) => this.toDomain(doc));
  }

  async distinctTags(): Promise<string[]> {
    const tags = await MonitorModel.distinct("tags", {});
    return tags;
  }

  private toDomain(doc: HydratedDocument<MonitorDoc>): IMonitor {
    return {
      id: toDomainId(doc._id),
      userId: String(doc.userId),
      name: doc.name,
      type: doc.type,
      target: doc.target,
      port: doc.port,
      portProtocol: doc.portProtocol,
      interval: doc.interval,
      retries: doc.retries,
      retryInterval: doc.retryInterval,
      group: doc.group,
      tags: doc.tags,
      isActive: doc.isActive,
      notificationIds: (doc.notificationIds ?? []).map((id) => String(id)),
      headers: doc.headers ? this.secrets.openHeaders(Object.fromEntries(doc.headers)) : {},
      userAgent: doc.userAgent,
      ignoreTls: doc.ignoreTls,
      sameHostAsAzkin: doc.sameHostAsAzkin,
      integrityEnabled: doc.integrityEnabled,
      integrityProfile: doc.integrityProfile,
      integrityIgnoredCssSelectors: doc.integrityIgnoredCssSelectors,
      integrityVisualMasks: (doc.integrityVisualMasks ?? []).map((m) => ({
        x: m.x,
        y: m.y,
        width: m.width,
        height: m.height,
      })),
      integrityAllowedScripts: doc.integrityAllowedScripts,
      integrityThreshold: doc.integrityThreshold,
      pushToken: doc.pushToken,
      keyword: doc.keyword,
      keywordMethod: doc.keywordMethod,
      dnsResolver: doc.dnsResolver,
      dnsRecordType: doc.dnsRecordType,
      
      // SNMP domain fields
      snmpVersion: doc.snmpVersion,
      snmpCommunity: this.secrets.openMonitorFields({ snmpCommunity: doc.snmpCommunity }).snmpCommunity,
      snmpPort: doc.snmpPort,
      snmpOid: doc.snmpOid,
      snmpV3Username: doc.snmpV3Username,
      snmpV3AuthProtocol: doc.snmpV3AuthProtocol as IMonitor["snmpV3AuthProtocol"],
      snmpV3AuthKey: this.secrets.openMonitorFields({ snmpV3AuthKey: doc.snmpV3AuthKey }).snmpV3AuthKey,
      snmpV3PrivProtocol: doc.snmpV3PrivProtocol as IMonitor["snmpV3PrivProtocol"],
      snmpV3PrivKey: this.secrets.openMonitorFields({ snmpV3PrivKey: doc.snmpV3PrivKey }).snmpV3PrivKey,

      importedFromFederatedInstanceId: doc.importedFromFederatedInstanceId ? String(doc.importedFromFederatedInstanceId) : null,
      lastOutageStartedAt: doc.lastOutageStartedAt ?? null,
      ongoingOutageStartedAt: doc.ongoingOutageStartedAt ?? null,
      outageRecoveryUpSince: doc.outageRecoveryUpSince ?? null,
      debugMode: doc.debugMode ?? false,
      debugUntil: doc.debugUntil ?? null,
      debugStartedBy: doc.debugStartedBy ?? null,

      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }
}
