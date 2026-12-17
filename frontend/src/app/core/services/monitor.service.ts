// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Injectable, signal, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map, tap } from 'rxjs';
import { normalizeMonitorStatus } from '../utils/monitor-status.util';

// Tipos del dominio alineados con el spec (spec/03-modelo-datos.md)
export interface IMonitor {
  id: string;
  userId: string;
  name: string;
  type: 'http' | 'ping' | 'port' | 'dns' | 'push' | 'snmp';
  target?: string;
  port?: number;
  portProtocol?: 'tcp' | 'udp';
  interval: number;
  retries: number;
  timeout: number;
  status: 'UP' | 'DOWN' | 'PENDING' | 'MAINTENANCE' | 'DEGRADED';
  lastCheckedAt?: string;
  group?: string | null;
  tags?: string[];
  isActive: boolean;
  pushToken?: string;
  /** Modo debug activo (sin alertas, con trazas detalladas). */
  debugMode?: boolean;
  debugUntil?: string | null;
  lastPing?: number;
  uptime24h?: number;
  lastErrorMsg?: string;
  lastOutageStartedAt?: string | null;
  notificationIds?: string[];
  isLocalNetworkDown?: boolean;
  /** El target vive en el mismo servidor físico que Azkin (ver checkers/same-host-fallback.ts). */
  sameHostAsAzkin?: boolean;
  skipCveAnalysis?: boolean;
  ignoreTls?: boolean;
  userAgent?: string;

  // HTTP: palabra clave a buscar (o a no encontrar) en la respuesta
  keyword?: string;
  keywordMethod?: 'presence' | 'absence';

  // DNS
  dnsResolver?: string;
  dnsRecordType?: 'A' | 'AAAA' | 'CNAME' | 'MX' | 'TXT';

  // SNMP Fields
  snmpVersion?: 'v1' | 'v2c' | 'v3';
  snmpCommunity?: string;
  snmpPort?: number;
  snmpOid?: string;
  snmpV3Username?: string;
  snmpV3AuthProtocol?: 'md5' | 'sha';
  snmpV3AuthKey?: string;
  snmpV3PrivProtocol?: 'des' | 'aes';
  snmpV3PrivKey?: string;

  // Cert & Domain Expiry
  certExpiry?: number | null;
  certExpiryAt?: string | null;
  domainExpiry?: number | null;
  edgeProtection?: string | null;

  // Integridad Visual / Anti-Defacement
  integrityEnabled?: boolean;
  integrityProfile?: 'static' | 'dynamic';
  integrityIgnoredCssSelectors?: string[];
  integrityThreshold?: number;
}

export interface IHeartbeat {
  monitorId: string;
  status: 'UP' | 'DOWN' | 'MAINTENANCE' | 'DEGRADED';
  latency?: number;
  message?: string;
  timestamp: string;
  isLocalNetworkDown?: boolean;
}

/** Fila de la tabla de eventos (heartbeats individuales) bajo el gráfico de detalle. */
export interface MonitorEvent {
  monitorId: string;
  monitorName: string;
  target: string;
  timestamp: string;
  /** PENDING = fallo en período de reintento, aún no es una caída confirmada. */
  status: 'UP' | 'DOWN' | 'PENDING' | 'MAINTENANCE' | 'DEGRADED';
  ping: number | null;
  msg: string | null;
  /** Tipo de fallo estructurado (DNS, CONN_REFUSED, TIMEOUT, TLS_SELF_SIGNED…). */
  errorCode?: string | null;
  /** Generado con el monitor en modo debug. */
  debug?: boolean;
}

/** Resumen de "caídas cortas" (flapping) de las últimas 24 h. */
export interface MonitorFlappingSummary {
  windowHours: number;
  checks: number;
  transitions: number;
  failures: number;
  recoveredOnRetry: number;
  topErrorCode: string | null;
  topErrorCount: number;
  topErrorHint: string | null;
  errors: { errorCode: string; count: number }[];
}

/** Punto de `GET /stats/monitor/:id/history` y del historial de un grupo. */
export interface MonitorHistoryPoint {
  timestamp: string;
  status: number | string;
  ping: number | null;
  isLocalNetworkDown?: boolean;
}

export interface MonitorHistoryResponse {
  monitorId: string;
  points: MonitorHistoryPoint[];
}

/** `GET /stats/groups/:name/overview`: monitores del grupo y el historial de cada uno. */
export interface GroupOverviewResponse {
  group: string;
  overallStatus: string;
  avgPing: number | null;
  history: { monitorId: string; monitorName: string; points: MonitorHistoryPoint[] }[];
}

export interface IMonitorGroup {
  name: string;
  worstStatus: 'UP' | 'DOWN' | 'PENDING' | 'MAINTENANCE' | 'DEGRADED';
  avgLatency: number;
  monitors: IMonitor[];
}

/** DTO tal como llega del backend: `lastStatus` en vez del `status` normalizado del dominio. */
type MonitorDto = Omit<IMonitor, 'status'> & { lastStatus: number | string | null };

export interface IHeartbeatEvent {
  monitorId: string;
  status: number | string;
  latency?: number;
  ping?: number;
  msg?: string | null;
  timestamp: string;
  certExpiry?: number | null;
  certExpiryAt?: string | null;
  domainExpiry?: number | null;
  edgeProtection?: string | null;
  isLocalNetworkDown?: boolean;
  errorCode?: string | null;
  debug?: boolean;
}

@Injectable({ providedIn: 'root' })
export class MonitorService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = '/api/v1';

  // Signal central de la lista de monitores del admin actual
  readonly monitors = signal<IMonitor[]>([]);
  // Signal de los grupos de monitores (para el GroupDashboard)
  readonly groups = signal<IMonitorGroup[]>([]);

  /**
   * Carga todos los monitores del admin autenticado y actualiza el Signal
   */
  loadMonitors(): Observable<IMonitor[]> {
    return this.http.get<MonitorDto[]>(`${this.apiUrl}/monitors`).pipe(
      map((data) => data.map((m) => ({ ...m, status: normalizeMonitorStatus(m.lastStatus) }))),
      tap((mapped) => this.monitors.set(mapped))
    );
  }

  /**
   * Carga la vista consolidada de grupos de monitores para el dashboard
   */
  loadGroups(): Observable<IMonitorGroup[]> {
    return this.http.get<IMonitorGroup[]>(`/api/v1/stats/groups`).pipe(
      tap(data => this.groups.set(data))
    );
  }

  /**
   * Retorna el historial de heartbeats de un monitor según una ventana de tiempo en ms
   */
  getHistory(monitorId: string, durationMs: number = 12 * 60 * 60 * 1000): Observable<MonitorHistoryResponse> {
    return this.http.get<MonitorHistoryResponse>(`/api/v1/stats/monitor/${monitorId}/history`, {
      params: { durationMs: String(durationMs) }
    });
  }

  /**
   * Obtiene el resumen detallado de un Monitor Group (gráfico multilínea + caídas)
   */
  getGroupOverview(groupName: string): Observable<GroupOverviewResponse> {
    return this.http.get<GroupOverviewResponse>(`/api/v1/stats/groups/${encodeURIComponent(groupName)}/overview`);
  }

  /**
   * Eventos (heartbeats individuales, con mensaje de error) de un monitor en una ventana de
   * tiempo — alimenta la tabla bajo el gráfico de detalle (por defecto últimos 30 min).
   */
  getMonitorEvents(monitorId: string, durationMs: number = 30 * 60 * 1000): Observable<MonitorEvent[]> {
    return this.http.get<MonitorEvent[]>(`/api/v1/stats/monitor/${monitorId}/events`, {
      params: { durationMs: String(durationMs) }
    });
  }

  /**
   * Resumen de "caídas cortas" (flapping) de un monitor en las últimas 24 h.
   */
  getMonitorFlapping(monitorId: string): Observable<MonitorFlappingSummary> {
    return this.http.get<MonitorFlappingSummary>(`/api/v1/stats/monitor/${monitorId}/flapping`);
  }

  /**
   * Igual que `getMonitorEvents` pero para todos los monitores de un Monitor Group a la vez.
   */
  getGroupEvents(groupName: string, durationMs: number = 30 * 60 * 1000): Observable<MonitorEvent[]> {
    return this.http.get<MonitorEvent[]>(`/api/v1/stats/groups/${encodeURIComponent(groupName)}/events`, {
      params: { durationMs: String(durationMs) }
    });
  }

  /**
   * Crea un nuevo monitor y actualiza el Signal local sin recargar todos
   */
  create(monitor: Partial<IMonitor>): Observable<IMonitor> {
    return this.http.post<MonitorDto>(`${this.apiUrl}/monitors`, monitor).pipe(
      map((created) => ({ ...created, status: normalizeMonitorStatus(created.lastStatus) })),
      tap((mapped) => this.monitors.update(list => [...list, mapped]))
    );
  }

  /**
   * Actualiza un monitor existente en el backend y en el Signal local
   */
  update(id: string, monitor: Partial<IMonitor>): Observable<IMonitor> {
    return this.http.put<MonitorDto>(`${this.apiUrl}/monitors/${id}`, monitor).pipe(
      map((updated) => ({ ...updated, status: normalizeMonitorStatus(updated.lastStatus) })),
      tap((mapped) => this.monitors.update(list => list.map(m => m.id === id ? mapped : m)))
    );
  }

  /**
   * Elimina un monitor en el backend y lo remueve del Signal local
   */
  delete(id: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/monitors/${id}`).pipe(
      tap(() => this.monitors.update(list => list.filter(m => m.id !== id)))
    );
  }

  /**
   * Elimina varios monitores en una sola operación.
   */
  bulkDelete(ids: string[]): Observable<{ deletedCount: number; deletedIds: string[] }> {
    return this.http.post<{ deletedCount: number; deletedIds: string[] }>(`${this.apiUrl}/monitors/bulk-delete`, { ids }).pipe(
      tap(({ deletedIds }) => this.monitors.update(list => list.filter(m => !deletedIds.includes(m.id))))
    );
  }

  /**
   * Asigna o quita un canal de notificación en varios monitores a la vez — evita tener que
   * editar monitor por monitor cuando se reemplaza un canal (crear uno nuevo no lo vuelve a
   * asociar automáticamente a los monitores que usaban el anterior).
   */
  bulkAssignNotification(monitorIds: string[], notificationId: string, action: 'add' | 'remove'): Observable<{ updatedCount: number }> {
    return this.http.post<{ updatedCount: number }>(`${this.apiUrl}/monitors/bulk-assign-notification`, { monitorIds, notificationId, action });
  }

  /**
   * Aplica el mismo patch (TLS, etiquetas, canales de alerta, Integridad Visual) a varios
   * monitores a la vez — usado por el panel de edición masiva de un grupo.
   */
  bulkUpdate(monitorIds: string[], patch: Partial<IMonitor>): Observable<{ updatedCount: number }> {
    return this.http.post<{ updatedCount: number }>(`${this.apiUrl}/monitors/bulk-update`, { monitorIds, patch });
  }

  /**
   * Actualiza el estado de un monitor en el Signal local al recibir eventos de Socket.io
   */
  applyHeartbeat(heartbeat: IHeartbeatEvent): void {
    this.monitors.update(list =>
      list.map(m => {
        if (m.id !== heartbeat.monitorId) return m;

        const statusStr = normalizeMonitorStatus(heartbeat.status);
        return {
          ...m,
          status: statusStr,
          lastCheckedAt: heartbeat.timestamp,
          lastPing: heartbeat.latency ?? heartbeat.ping,
          lastErrorMsg: (statusStr === 'DOWN' || statusStr === 'MAINTENANCE' || statusStr === 'DEGRADED') ? heartbeat.msg ?? undefined : undefined,
          certExpiry: heartbeat.certExpiry !== undefined ? heartbeat.certExpiry : m.certExpiry,
          certExpiryAt: heartbeat.certExpiryAt !== undefined ? heartbeat.certExpiryAt : m.certExpiryAt,
          domainExpiry: heartbeat.domainExpiry !== undefined ? heartbeat.domainExpiry : m.domainExpiry,
          isLocalNetworkDown: heartbeat.isLocalNetworkDown
        };
      })
    );
  }
}
