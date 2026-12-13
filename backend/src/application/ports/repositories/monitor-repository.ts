// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IMonitor } from "../../../domain/entities/monitor";
import { MonitorType } from "../../../domain/value-objects/monitor-type";

export interface CreateMonitorData {
  userId: string;
  name: string;
  type: MonitorType;
  target: string;
  port?: number;
  portProtocol?: "tcp" | "udp";
  interval: number;
  retries: number;
  retryInterval: number;
  group: string | null;
  tags: string[];
  notificationIds: string[];
  pushToken?: string;
  keyword?: string;
  keywordMethod?: "presence" | "absence";
  dnsResolver?: string;
  dnsRecordType?: "A" | "AAAA" | "CNAME" | "MX" | "TXT";
  
  // SNMP Fields
  snmpVersion?: "v1" | "v2c" | "v3";
  snmpCommunity?: string;
  snmpPort?: number;
  snmpOid?: string;
  snmpV3Username?: string;
  snmpV3AuthProtocol?: "md5" | "sha";
  snmpV3AuthKey?: string;
  snmpV3PrivProtocol?: "des" | "aes";
  snmpV3PrivKey?: string;

  headers?: Record<string, string>;
  userAgent?: string;
  ignoreTls?: boolean;
  skipCveAnalysis?: boolean;
  sameHostAsAzkin?: boolean;
  integrityEnabled?: boolean;
  integrityProfile?: "static" | "dynamic";
  integrityIgnoredCssSelectors?: string[];
  integrityVisualMasks?: { x: number; y: number; width: number; height: number }[];
  integrityAllowedScripts?: string[];
  integrityThreshold?: number;
  importedFromFederatedInstanceId?: string | null;
}

export interface UpdateMonitorData {
  name?: string;
  type?: MonitorType;
  target?: string;
  port?: number;
  portProtocol?: "tcp" | "udp";
  interval?: number;
  retries?: number;
  retryInterval?: number;
  group?: string | null;
  tags?: string[];
  notificationIds?: string[];
  isActive?: boolean;
  pushToken?: string;
  keyword?: string;
  keywordMethod?: "presence" | "absence";
  dnsResolver?: string;
  dnsRecordType?: "A" | "AAAA" | "CNAME" | "MX" | "TXT";

  // SNMP Fields
  snmpVersion?: "v1" | "v2c" | "v3";
  snmpCommunity?: string;
  snmpPort?: number;
  snmpOid?: string;
  snmpV3Username?: string;
  snmpV3AuthProtocol?: "md5" | "sha";
  snmpV3AuthKey?: string;
  snmpV3PrivProtocol?: "des" | "aes";
  snmpV3PrivKey?: string;

  headers?: Record<string, string>;
  userAgent?: string;
  ignoreTls?: boolean;
  skipCveAnalysis?: boolean;
  sameHostAsAzkin?: boolean;
  integrityEnabled?: boolean;
  integrityProfile?: "static" | "dynamic";
  integrityIgnoredCssSelectors?: string[];
  integrityVisualMasks?: { x: number; y: number; width: number; height: number }[];
  integrityAllowedScripts?: string[];
  integrityThreshold?: number;
  lastOutageStartedAt?: Date | null;
  ongoingOutageStartedAt?: Date | null;
  outageRecoveryUpSince?: Date | null;
  debugMode?: boolean;
  debugUntil?: Date | null;
  debugStartedBy?: string | null;
}

/**
 * Sin aislamiento por tenant entre Admins (spec/03-modelo-datos.md §8): todos los monitores
 * son un único pool global. `userId` en el documento es solo trazabilidad de creación.
 */
export interface IMonitorRepository {
  create(data: CreateMonitorData): Promise<IMonitor>;
  /** Todos los monitores del sistema (pool global, sin filtro de propietario). */
  findAll(): Promise<IMonitor[]>;
  findById(id: string): Promise<IMonitor | null>;
  /** Monitor pasivo (`type: "push"`) dueño de ese token, o null. */
  findByPushToken(pushToken: string): Promise<IMonitor | null>;
  /** Monitores con el modo debug activo (vencidos incluidos: los desactiva el cron). */
  findInDebug(): Promise<IMonitor[]>;
  update(id: string, data: UpdateMonitorData): Promise<IMonitor | null>;
  delete(id: string): Promise<boolean>;
  /** Borra múltiples monitores. Devuelve la cantidad realmente eliminada. */
  deleteMany(ids: string[]): Promise<number>;
  /** Borra todos los monitores del pool global. Devuelve la cantidad eliminada ("Purgar instancia"). */
  deleteAll(): Promise<number>;
  /** Contexto de sistema: monitores activos de todos los usuarios (bootstrap del scheduler). */
  findAllActive(): Promise<IMonitor[]>;
  distinctTags(): Promise<string[]>;
}
