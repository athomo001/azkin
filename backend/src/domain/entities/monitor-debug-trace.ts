// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial

export type DebugTraceTrigger = "scheduled" | "check-now";

/**
 * QA-036: traza de UN chequeo de un monitor en modo debug (o de un "Probar ahora", QA-035).
 * Herramienta de diagnóstico interno: se guarda en su propia colección (`monitor_debug_traces`,
 * TTL 15 días), nunca en `heartbeats`, y no se incluye en los respaldos.
 *
 * Los datos sensibles llegan ya enmascarados desde los checkers: cabeceras con credenciales,
 * `user:pass@` de las URLs y credenciales SNMP nunca se guardan en claro.
 */
export interface IMonitorDebugTrace {
  id?: string;
  monitorId: string;
  timestamp: Date;
  trigger: DebugTraceTrigger;
  /** Duración total del chequeo, incluidos diagnósticos auxiliares. */
  durationMs: number;
  context: {
    monitorName: string;
    type: string;
    target: string;
    interval: number;
    retries: number;
    retryInterval: number;
    ignoreTls: boolean;
    sameHostAsAzkin: boolean;
    keyword: string | null;
    keywordMethod: string | null;
    /** Nº de reintento en curso al momento del chequeo (0 = chequeo normal). */
    retryAttempt: number;
    /** Por qué se programó este chequeo: intervalo normal, reintento o aceleración (no-UP). */
    reason: "normal" | "retry" | "accelerated" | "manual";
    previousStatus: string | null;
  };
  result: {
    ok: boolean;
    ping: number | null;
    msg: string | null;
    errorCode: string | null;
    detail: Record<string, unknown> | null;
  };
  network: {
    /** Si se ejecutó el diagnóstico de corte de Internet (solo objetivos públicos que fallan). */
    checked: boolean;
    localNetworkDown: boolean;
  };
  decision: {
    status: string;
    /** Regla que decidió el estado, en lenguaje natural. */
    rule: string;
    nextDelaySeconds: number | null;
  };
  alert: {
    /** Si, fuera del modo debug, este chequeo habría enviado una alerta. */
    wouldNotify: boolean;
    eventType: string | null;
    channels: number;
    /** Por qué no se notificó (debug, flapping, ISP Outage, mantenimiento, sin transición…). */
    suppressedBy: string | null;
  };
}
