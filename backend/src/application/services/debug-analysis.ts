// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IMonitorDebugTrace } from "../../domain/entities/monitor-debug-trace";
import { ERROR_CODE_HINTS, CheckErrorCode } from "./check-error-code";

/** Puntos máximos de la serie temporal que se envía al gráfico del panel de análisis. */
const MAX_SERIES_POINTS = 600;

export interface DebugErrorGroup {
  errorCode: string;
  count: number;
  firstAt: string;
  lastAt: string;
  sampleMsg: string | null;
  hint: string | null;
}

export interface DebugSeriesPoint {
  t: string;
  status: string;
  ping: number | null;
  dnsMs: number | null;
  ttfbMs: number | null;
  totalMs: number | null;
  connections: number | null;
}

export interface DebugRecommendation {
  key: "ignoreTls" | "retries" | "interval";
  title: string;
  reason: string;
  /** Cambios a aplicar al monitor si el Admin confirma. */
  patch: Record<string, unknown>;
}

export interface DebugSummary {
  total: number;
  from: string | null;
  to: string | null;
  byStatus: Record<string, number>;
  failures: number;
  failureRate: number;
  transitions: number;
  /** Fallos (PENDING) que se recuperaron en el reintento siguiente. */
  recoveredOnRetry: number;
  wouldHaveNotified: number;
  ispOutageFailures: number;
  hostGatewayResults: number;
  latency: { p50: number | null; p95: number | null; max: number | null };
  topError: string | null;
  errors: DebugErrorGroup[];
  series: DebugSeriesPoint[];
  insights: string[];
  recommendations: DebugRecommendation[];
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

/** Fallos que ocurren antes de recibir cualquier respuesta del equipo (ni TLS ni HTTP). */
const CONNECTION_LEVEL_CODES = ["TIMEOUT", "CONN_REFUSED", "HOST_UNREACHABLE", "CONN_RESET"] as const;

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Análisis incremental de las trazas de un monitor. Se alimenta traza por traza (en orden
 * cronológico) para no cargar 100.000 documentos en memoria, y al final produce estadísticas,
 * errores agrupados, una serie temporal reducida para el gráfico, frases de resumen automático y
 * recomendaciones aplicables.
 */
export class DebugAnalyzer {
  private total = 0;
  private firstAt: Date | null = null;
  private lastAt: Date | null = null;
  private readonly byStatus: Record<string, number> = {};
  private failures = 0;
  private transitions = 0;
  private recoveredOnRetry = 0;
  private wouldHaveNotified = 0;
  private ispOutageFailures = 0;
  private hostGatewayResults = 0;
  private prevStatus: string | null = null;
  private readonly pings: number[] = [];
  private readonly errors = new Map<string, DebugErrorGroup>();
  private readonly rawSeries: DebugSeriesPoint[] = [];
  private connFailSum = 0;
  private connFailCount = 0;
  private slowFirstChecks = 0;
  private lastDay: string | null = null;
  private lastTarget: string | null = null;

  add(trace: IMonitorDebugTrace): void {
    this.total++;
    const ts = new Date(trace.timestamp);
    this.firstAt ??= ts;
    this.lastAt = ts;
    const status = trace.decision?.status ?? "UNKNOWN";
    this.byStatus[status] = (this.byStatus[status] ?? 0) + 1;
    if (trace.context?.target) this.lastTarget = trace.context.target;

    const failed = status === "DOWN" || status === "PENDING";
    if (failed) this.failures++;
    if (this.prevStatus !== null && status !== this.prevStatus && status !== "PENDING" && this.prevStatus !== "PENDING") this.transitions++;
    if (this.prevStatus === "PENDING" && status === "UP") this.recoveredOnRetry++;
    this.prevStatus = status;

    if (trace.alert?.wouldNotify) this.wouldHaveNotified++;
    if (failed && trace.network?.localNetworkDown) this.ispOutageFailures++;

    const detail = (trace.result?.detail ?? {}) as Record<string, unknown>;
    const fallback = detail.hostGatewayFallback as { usedAsResult?: boolean } | undefined;
    if (fallback?.usedAsResult) this.hostGatewayResults++;

    const ping = num(trace.result?.ping);
    if (ping !== null) this.pings.push(ping);

    const code = trace.result?.errorCode;
    if (code) {
      const group = this.errors.get(code);
      if (group) {
        group.count++;
        group.lastAt = ts.toISOString();
      } else {
        this.errors.set(code, {
          errorCode: code,
          count: 1,
          firstAt: ts.toISOString(),
          lastAt: ts.toISOString(),
          sampleMsg: trace.result?.msg ?? null,
          hint: ERROR_CODE_HINTS[code as CheckErrorCode] ?? null,
        });
      }
    }

    const connections = num((detail.connectionsBefore as Record<string, unknown> | undefined)?.connected);
    if (failed && (code === "CONN_RESET" || code === "TIMEOUT") && connections !== null) {
      this.connFailSum += connections;
      this.connFailCount++;
    }

    // Primer chequeo de cada día (el sondeo SSL/WHOIS se renueva cada 24 h).
    const day = ts.toISOString().slice(0, 10);
    if (day !== this.lastDay) {
      this.lastDay = day;
      if (status === "DEGRADED") this.slowFirstChecks++;
    }

    const stages = (detail.stages ?? {}) as Record<string, Record<string, unknown> | undefined>;
    const response = (detail.response ?? {}) as Record<string, unknown>;
    this.rawSeries.push({
      t: ts.toISOString(),
      status,
      ping,
      dnsMs: num(stages.dns?.ms),
      ttfbMs: num(response.ttfbMs),
      totalMs: num(response.totalMs),
      connections,
    });
  }

  finish(context?: { ignoreTls?: boolean; retries?: number; interval?: number; retryInterval?: number; type?: string }): DebugSummary {
    const sorted = [...this.pings].sort((a, b) => a - b);
    const errors = [...this.errors.values()].sort((a, b) => b.count - a.count);
    const summary: DebugSummary = {
      total: this.total,
      from: this.firstAt?.toISOString() ?? null,
      to: this.lastAt?.toISOString() ?? null,
      byStatus: this.byStatus,
      failures: this.failures,
      failureRate: this.total ? this.failures / this.total : 0,
      transitions: this.transitions,
      recoveredOnRetry: this.recoveredOnRetry,
      wouldHaveNotified: this.wouldHaveNotified,
      ispOutageFailures: this.ispOutageFailures,
      hostGatewayResults: this.hostGatewayResults,
      latency: { p50: percentile(sorted, 50), p95: percentile(sorted, 95), max: sorted.length ? sorted[sorted.length - 1] : null },
      topError: errors[0]?.errorCode ?? null,
      errors,
      series: this.downsample(),
      insights: [],
      recommendations: [],
    };
    summary.insights = this.buildInsights(summary);
    summary.recommendations = this.buildRecommendations(summary, context ?? {});
    return summary;
  }

  private downsample(): DebugSeriesPoint[] {
    if (this.rawSeries.length <= MAX_SERIES_POINTS) return this.rawSeries;
    const step = this.rawSeries.length / MAX_SERIES_POINTS;
    const out: DebugSeriesPoint[] = [];
    for (let i = 0; i < MAX_SERIES_POINTS; i++) {
      const start = Math.floor(i * step);
      const end = Math.floor((i + 1) * step);
      const bucket = this.rawSeries.slice(start, end);
      // El punto representativo del tramo es el peor: no se pierden fallos al reducir.
      const worst = bucket.find((p) => p.status === "DOWN") ?? bucket.find((p) => p.status !== "UP") ?? bucket[bucket.length - 1];
      out.push(worst);
    }
    return out;
  }

  private buildInsights(s: DebugSummary): string[] {
    const insights: string[] = [];
    if (s.total === 0) return ["Todavía no hay trazas: el monitor recién entró en modo debug o no se ha chequeado."];
    const pct = (n: number) => `${Math.round((n / Math.max(1, s.failures)) * 100)} %`;

    insights.push(
      `${s.total} chequeos analizados: ${s.failures} fallidos (${(s.failureRate * 100).toFixed(1)} %), ${s.transitions} cambios de estado confirmados.`,
    );
    const neverConnected = this.neverConnected(s);
    if (neverConnected) insights.push(neverConnected);
    const reset = this.errors.get("CONN_RESET")?.count ?? 0;
    const timeout = this.errors.get("TIMEOUT")?.count ?? 0;
    if (!neverConnected && s.failures > 0 && reset + timeout >= s.failures * 0.6) {
      const avgConn = this.connFailCount ? this.connFailSum / this.connFailCount : null;
      insights.push(
        `El ${pct(reset + timeout)} de los fallos son cortes de conexión o timeouts` +
          (avgConn !== null ? ` con ${avgConn.toFixed(1)} conexiones abiertas en promedio hacia el host` : "") +
          ": probable saturación del equipo. Sube el intervalo y los reintentos.",
      );
    }
    if (s.ispOutageFailures > 0) {
      insights.push(`${s.ispOutageFailures} de ${s.failures} fallos coinciden con el diagnóstico de corte de Internet del servidor (ISP Outage).`);
    }
    if (this.errors.has("TLS_SELF_SIGNED")) {
      insights.push(`El certificado no valida (autofirmado o CA interna) en ${this.errors.get("TLS_SELF_SIGNED")!.count} chequeos: falla siempre, no de forma intermitente.`);
    }
    const latency = this.errors.get("LATENCY")?.count ?? 0;
    if (latency > 0) {
      insights.push(
        this.slowFirstChecks > 0 && this.slowFirstChecks >= latency * 0.5
          ? `La latencia supera el umbral sobre todo en el primer chequeo del día (${this.slowFirstChecks} de ${latency}): coincide con la renovación diaria del sondeo SSL.`
          : `${latency} chequeos superaron el umbral de latencia (DEGRADED). p95 = ${s.latency.p95 ?? "?"} ms.`,
      );
    }
    if (s.recoveredOnRetry > 0) {
      insights.push(`${s.recoveredOnRetry} fallos se recuperaron en el reintento siguiente: son transitorios, no caídas reales.`);
    }
    if (s.hostGatewayResults > 0) {
      insights.push(`${s.hostGatewayResults} resultados UP vinieron del reintento vía host.docker.internal: no prueban que el objetivo real esté arriba.`);
    }
    if (s.wouldHaveNotified > 0) {
      insights.push(`Fuera del modo debug se habrían enviado ${s.wouldHaveNotified} alertas en este período.`);
    }
    if (s.failures === 0) insights.push("Sin fallos en el período analizado.");
    return insights;
  }

  /**
   * Si ningún chequeo del período obtuvo respuesta y casi todos fallaron al conectar, el problema
   * no es intermitente: el servidor de Azkin no llega al equipo. Reintentos o un intervalo mayor
   * no lo arreglan, y sugerirlos esconde la causa real (firewall, ruta o subred de Docker).
   */
  private neverConnected(s: DebugSummary): string | null {
    const answered = (s.byStatus.UP ?? 0) + (s.byStatus.DEGRADED ?? 0);
    if (answered > 0 || s.failures < 3) return null;
    const connectionFailures = CONNECTION_LEVEL_CODES.reduce((sum, code) => sum + (this.errors.get(code)?.count ?? 0), 0);
    if (connectionFailures < s.failures * 0.9) return null;

    let where = "el equipo";
    let isHttps = false;
    try {
      const url = new URL(this.lastTarget ?? "");
      where = `${url.hostname}:${url.port || (url.protocol === "https:" ? "443" : "80")}`;
      isHttps = url.protocol === "https:";
    } catch {
      if (this.lastTarget) where = this.lastTarget;
    }
    const top = s.topError;
    const cause =
      top === "CONN_REFUSED"
        ? "el puerto rechaza la conexión: el servicio no escucha ahí, o un firewall responde con rechazo a la IP del servidor de Azkin"
        : top === "HOST_UNREACHABLE"
          ? "no hay ruta hacia el equipo desde el servidor de Azkin (red, VLAN o firewall)"
          : "los paquetes no reciben respuesta: un firewall los descarta o no hay ruta desde el servidor de Azkin";
    return (
      `Ningún chequeo logró conectar con ${where} en todo el período: no es intermitencia ni saturación, ${cause}. ` +
      "Que el equipo abra desde tu navegador no prueba que el servidor de Azkin llegue: " +
      "revisa el firewall del equipo (lista de IPs permitidas; en Proxmox, Datacenter → Firewall), la ruta o VLAN desde el servidor " +
      "y que la subred de Docker no se solape con la del equipo. Prueba desde el servidor con " +
      `\`curl -kv ${this.lastTarget ?? where}\`` +
      (isHttps ? ". La validación del certificado no influye: el fallo ocurre antes del handshake TLS." : ".")
    );
  }

  private buildRecommendations(
    s: DebugSummary,
    ctx: { ignoreTls?: boolean; retries?: number; interval?: number; retryInterval?: number; type?: string },
  ): DebugRecommendation[] {
    const recs: DebugRecommendation[] = [];
    if (this.errors.has("TLS_SELF_SIGNED") && ctx.type === "http" && !ctx.ignoreTls) {
      recs.push({
        key: "ignoreTls",
        title: "Activar «Ignorar validación de certificado SSL/TLS»",
        reason: "El certificado es autofirmado o de una CA interna que el contenedor no reconoce.",
        patch: { ignoreTls: true },
      });
    }
    // Si nunca conectó, reintentos e intervalo no cambian nada: la acción está en la red.
    if (this.neverConnected(s)) return recs;
    const unstable = (this.errors.get("CONN_RESET")?.count ?? 0) + (this.errors.get("TIMEOUT")?.count ?? 0);
    if (unstable > 0 && (ctx.retries ?? 0) < 2) {
      recs.push({
        key: "retries",
        title: "Subir los reintentos a 2",
        reason: "Hay cortes/timeouts transitorios: con reintentos no se confirman caídas que se recuperan solas.",
        patch: { retries: 2, retryInterval: Math.max(ctx.retryInterval ?? 60, 30) },
      });
    }
    if (unstable >= Math.max(3, s.failures * 0.5) && (ctx.interval ?? 0) < 120) {
      recs.push({
        key: "interval",
        title: "Subir el intervalo a 120 s",
        reason: "Los equipos con pocas conexiones simultáneas (BMCs, Proxmox) se saturan con chequeos frecuentes.",
        patch: { interval: 120 },
      });
    }
    return recs;
  }
}

/** Atajo: analiza una secuencia de trazas en orden cronológico. */
export async function analyzeTraces(
  traces: AsyncIterable<IMonitorDebugTrace> | Iterable<IMonitorDebugTrace>,
  context?: Parameters<DebugAnalyzer["finish"]>[0],
): Promise<DebugSummary> {
  const analyzer = new DebugAnalyzer();
  for await (const trace of traces as AsyncIterable<IMonitorDebugTrace>) analyzer.add(trace);
  return analyzer.finish(context);
}
