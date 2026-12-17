// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { MonitorStatus } from "../value-objects/monitor-status";

/** Medición append-only: no tiene identidad propia (sin id en el dominio). */
export interface IHeartbeat {
  monitorId: string;
  timestamp: Date;
  status: MonitorStatus;
  ping: number | null; // latencia ms; null cuando DOWN o no medible
  msg: string | null; // "200 - OK", "timeout", ...
  certExpiry?: number | null;
  certExpiryAt?: Date | null;
  domainExpiry?: number | null;
  edgeProtection?: string | null;
  isLocalNetworkDown?: boolean;
  /** Generado con el monitor en modo debug — fuera del uptime y de los informes. */
  debug?: boolean;
  /** Tipo de fallo estructurado (DNS, CONN_REFUSED, TIMEOUT, TLS_SELF_SIGNED…). */
  errorCode?: string | null;
}
