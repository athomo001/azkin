// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IMonitor } from "../../../domain/entities/monitor";
import { MonitorType } from "../../../domain/value-objects/monitor-type";

export interface CheckResult {
  ok: boolean;
  ping: number | null; // latencia en ms
  msg: string | null;
  certExpiry?: number | null;
  certExpiryAt?: Date | null;
  domainExpiry?: number | null;
  /** WAF / CDN / proxy detectado pasivamente en cabeceras HTTP (Cloudflare, Akamai, etc.). */
  edgeProtection?: string | null;
  /**
   * Detalle por etapa del chequeo (DNS, conexión, TLS, HTTP, salida del ping…). Solo se
   * completa cuando se pide `debug` (modo debug del monitor o "Probar ahora"); los campos dependen
   * del tipo de checker. `systemCode`/`httpStatus` alimentan la clasificación de `errorCode`.
   */
  detail?: CheckDetail;
}

export interface CheckDetail {
  systemCode?: string | null;
  httpStatus?: number | null;
  [key: string]: unknown;
}

export interface CheckOptions {
  /** Recolectar el detalle por etapa (más costoso: lee hasta 2 KB del body, mide DNS…). */
  debug?: boolean;
}

export interface ICheckStrategy {
  readonly type: MonitorType;
  check(monitor: IMonitor, options?: CheckOptions): Promise<CheckResult>;
}

export interface ICheckerRegistry {
  resolve(type: MonitorType): ICheckStrategy;
}
