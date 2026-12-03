// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';

export type DebugDuration = '1h' | '36h' | '7d' | 'unlimited';
export type DebugExportFormat = 'json' | 'ndjson' | 'csv';

export const DEBUG_DURATION_OPTIONS: { value: DebugDuration; label: string }[] = [
  { value: '1h', label: '1 hora' },
  { value: '36h', label: '36 horas' },
  { value: '7d', label: '7 días' },
  { value: 'unlimited', label: 'Hasta desactivarlo' },
];

export interface DebugMonitorOverview {
  id: string;
  name: string;
  type: string;
  group: string | null;
  debugMode: boolean;
  debugActive: boolean;
  debugUntil: string | null;
  debugStartedBy: string | null;
  traceCount: number;
  checks: number;
  failureRate: number;
  transitions: number;
  topError: string | null;
  latency: { p50: number | null; p95: number | null; max: number | null };
  lastTraceAt: string | null;
}

/** Detalle por etapa de una traza; cada checker completa solo las suyas. */
export interface TraceDetail {
  stages?: { dns?: { skipped?: boolean; ok?: boolean; ms?: number; addresses?: string[]; error?: string } };
  connectionsBefore?: { connected: number; running?: number };
  redirects?: { hop: number; status: number; to: string; ms: number }[];
  response?: { status: number; statusText: string; redirected?: boolean; finalUrl: string; ttfbMs: number; totalMs?: number };
  tls?: {
    protocol?: string;
    cipher?: string;
    subject?: string;
    issuer?: string;
    validTo?: string;
    authorized?: boolean;
    authorizationError?: string;
    selfSigned?: boolean;
  };
  keyword?: { keyword: string; found: boolean; method: string };
  body?: { snippet?: string; truncated?: boolean };
  ping?: { alive: boolean; packetLoss: number; min: number; avg: number; max: number };
  connection?: { host: string; port: number; protocol: string; ok: boolean; ms: number; code?: string };
  dns?: { query: string; recordType: string; resolver: string; error?: string };
  snmp?: { target: string; port: number; version: string; oid: string };
  hostGatewayFallback?: string;
  error?: { chain?: { code?: string; message: string }[] };
  systemCode?: string;
  [key: string]: unknown;
}

export interface DebugTrace {
  id?: string;
  monitorId: string;
  timestamp: string;
  trigger: 'scheduled' | 'check-now';
  durationMs: number;
  context: Record<string, unknown>;
  result: { ok: boolean; ping: number | null; msg: string | null; errorCode: string | null; detail: TraceDetail | null };
  network: { checked: boolean; localNetworkDown: boolean };
  decision: { status: string; rule: string; nextDelaySeconds: number | null };
  alert: { wouldNotify: boolean; eventType: string | null; channels: number; suppressedBy: string | null };
}

export interface DebugSummary {
  total: number;
  from: string | null;
  to: string | null;
  byStatus: Record<string, number>;
  failures: number;
  failureRate: number;
  transitions: number;
  recoveredOnRetry: number;
  wouldHaveNotified: number;
  ispOutageFailures: number;
  hostGatewayResults: number;
  latency: { p50: number | null; p95: number | null; max: number | null };
  topError: string | null;
  errors: { errorCode: string; count: number; firstAt: string; lastAt: string; sampleMsg: string | null; hint: string | null }[];
  series: { t: string; status: string; ping: number | null; dnsMs: number | null; ttfbMs: number | null; totalMs: number | null; connections: number | null }[];
  insights: string[];
  recommendations: { key: string; title: string; reason: string; patch: Record<string, unknown> }[];
}

export interface DebugRange {
  [key: string]: string | number | undefined;
  from?: string;
  to?: string;
}

/** QA-035/036: cliente de `/api/v1/debug` (solo Admin). */
@Injectable({ providedIn: 'root' })
export class DebugService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/v1/debug';

  overview(): Observable<{ monitors: DebugMonitorOverview[]; totalTraces: number; withoutAlerts: number }> {
    return this.http.get<{ monitors: DebugMonitorOverview[]; totalTraces: number; withoutAlerts: number }>(`${this.base}/monitors`);
  }

  setDebug(monitorId: string, enabled: boolean, duration?: DebugDuration, deleteTraces = false): Observable<{ debugMode: boolean; debugUntil: string | null }> {
    return this.http.post<{ debugMode: boolean; debugUntil: string | null }>(`${this.base}/monitors/${monitorId}`, { enabled, duration, deleteTraces });
  }

  bulkSetDebug(body: { group?: string; monitorIds?: string[]; enabled: boolean; duration?: DebugDuration }): Observable<{ updated: number }> {
    return this.http.post<{ updated: number }>(`${this.base}/bulk`, body);
  }

  checkNow(monitorId: string): Observable<{ trace: DebugTrace; hint: string | null }> {
    return this.http.post<{ trace: DebugTrace; hint: string | null }>(`${this.base}/monitors/${monitorId}/check-now`, {});
  }

  traces(monitorId: string, range: DebugRange & { limit?: number; before?: string } = {}): Observable<DebugTrace[]> {
    return this.http.get<DebugTrace[]>(`${this.base}/monitors/${monitorId}/traces`, { params: this.params(range) });
  }

  summary(monitorId: string, range: DebugRange = {}): Observable<DebugSummary> {
    return this.http.get<DebugSummary>(`${this.base}/monitors/${monitorId}/summary`, { params: this.params(range) });
  }

  count(monitorIds: string[] | null, range: DebugRange = {}, includeBody = false): Observable<{ count: number; estimatedBytes: number; large: boolean }> {
    return this.http.get<{ count: number; estimatedBytes: number; large: boolean }>(`${this.base}/traces/count`, {
      params: this.params({ ...range, monitorIds: monitorIds?.join(','), includeBody: includeBody ? 'true' : undefined }),
    });
  }

  deleteTraces(monitorId: string | null, range: DebugRange = {}): Observable<{ deleted: number }> {
    const url = monitorId ? `${this.base}/monitors/${monitorId}/traces` : `${this.base}/traces`;
    return this.http.delete<{ deleted: number }>(url, { params: this.params(range) });
  }

  exportMonitor(monitorId: string, format: DebugExportFormat, range: DebugRange, includeBody: boolean): Observable<Blob> {
    return this.http.get(`${this.base}/monitors/${monitorId}/export`, {
      params: this.params({ ...range, format, includeBody: includeBody ? 'true' : undefined }),
      responseType: 'blob',
    });
  }

  exportMany(monitorIds: string[] | 'all', format: DebugExportFormat, range: DebugRange, includeBody: boolean): Observable<Blob> {
    return this.http.post(`${this.base}/export`, { monitorIds, format, includeBody, ...range }, { responseType: 'blob' });
  }

  applyRecommendations(monitorId: string, keys: string[]): Observable<{ applied: string[] }> {
    return this.http.post<{ applied: string[] }>(`${this.base}/monitors/${monitorId}/apply-recommendations`, { keys });
  }

  private params(values: { [key: string]: string | number | undefined }): HttpParams {
    let p = new HttpParams();
    for (const [k, v] of Object.entries(values)) if (v !== undefined && v !== null && v !== '') p = p.set(k, String(v));
    return p;
  }
}
