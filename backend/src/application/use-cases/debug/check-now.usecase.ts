// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IMonitorRepository } from "../../ports/repositories/monitor-repository";
import { IMonitorDebugTraceRepository } from "../../ports/repositories/monitor-debug-trace-repository";
import { ICheckerRegistry } from "../../ports/services/check-strategy";
import { IMonitoringEngineConfigResolver } from "../../ports/services/monitoring-engine-config-resolver";
import { classifyCheckError, ERROR_CODE_HINTS, CheckErrorCode } from "../../services/check-error-code";
import { isDebugActive } from "../../services/debug-mode";
import { appendRawLogEntries } from "../../services/raw-debug-log";
import { buildTraceContext } from "../monitoring/execute-check.usecase";
import { IMonitorDebugTrace } from "../../../domain/entities/monitor-debug-trace";
import { NotFoundError } from "../../../domain/errors/domain-error";

export interface CheckNowOutput {
  trace: IMonitorDebugTrace;
  hint: string | null;
}

/**
 * QA-035: "Probar ahora". Ejecuta el chequeo del monitor una sola vez con el detalle por etapa
 * (DNS, conexión, TLS, HTTP, keyword…) y devuelve la traza. Es solo diagnóstico: no guarda
 * heartbeat, no toca el estado del scheduler ni envía alertas. Si el monitor está en modo debug,
 * la traza además se guarda junto a las demás (trigger "check-now").
 */
export class CheckNowUseCase {
  constructor(
    private readonly monitors: IMonitorRepository,
    private readonly registry: ICheckerRegistry,
    private readonly monitoringConfig: IMonitoringEngineConfigResolver,
    private readonly traces: IMonitorDebugTraceRepository,
  ) {}

  async execute(monitorId: string): Promise<CheckNowOutput> {
    const monitor = await this.monitors.findById(monitorId);
    if (!monitor) throw new NotFoundError("Monitor no encontrado");
    if (monitor.type === "push") {
      // Un monitor push no se consulta: lo llama el sistema externo.
      throw new NotFoundError("Un monitor push no se puede probar desde Azkin: espera la llamada del sistema externo");
    }

    const { degradedLatencyMs } = await this.monitoringConfig.resolve();
    const startedAt = performance.now();
    const result = await this.registry.resolve(monitor.type).check(monitor, { debug: true });
    const slow = result.ok && monitor.type === "http" && result.ping !== null && result.ping > degradedLatencyMs;
    const status = !result.ok ? "DOWN" : slow ? "DEGRADED" : "UP";
    const errorCode: CheckErrorCode | null = !result.ok
      ? classifyCheckError({ msg: result.msg, systemCode: result.detail?.systemCode ?? null, httpStatus: result.detail?.httpStatus ?? null })
      : slow
        ? "LATENCY"
        : null;

    const traceDetail = result.detail ?? null;
    const rule = !result.ok
      ? "Prueba manual fallida (sin reintentos: en el chequeo programado se aplican los reintentos configurados)"
      : slow
        ? `Respuesta correcta pero latencia ${result.ping} ms > umbral ${degradedLatencyMs} ms`
        : "Prueba manual correcta";
    appendRawLogEntries(traceDetail, startedAt, [
      `* Veredicto Probar ahora: ${status}${errorCode ? ` (errorCode=${errorCode})` : ""} — ${rule}`,
    ]);

    const trace: IMonitorDebugTrace = {
      monitorId: monitor.id,
      timestamp: new Date(),
      trigger: "check-now",
      durationMs: Math.round(performance.now() - startedAt),
      context: buildTraceContext(monitor, { lastStatus: null, retryAttempts: 0 }, true),
      result: { ok: result.ok, ping: result.ping, msg: result.msg, errorCode, detail: traceDetail },
      network: { checked: false, localNetworkDown: false },
      decision: {
        status,
        rule,
        nextDelaySeconds: null,
      },
      alert: { wouldNotify: false, eventType: null, channels: monitor.notificationIds.length, suppressedBy: "prueba manual: nunca alerta" },
    };

    if (isDebugActive(monitor)) await this.traces.save(trace);
    return { trace, hint: errorCode ? ERROR_CODE_HINTS[errorCode] : null };
  }
}
