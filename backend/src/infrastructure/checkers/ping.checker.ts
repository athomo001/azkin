// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { promise as pingPromise } from "ping";
import { CheckOptions, CheckResult, ICheckStrategy } from "../../application/ports/services/check-strategy";
import { RawDebugLogger } from "../../application/services/raw-debug-log";
import { IMonitor } from "../../domain/entities/monitor";
import { HOST_GATEWAY_HOSTNAME } from "./same-host-fallback";
import { isHostOrIp } from "../../application/services/target-validation";
import { EgressBlockedError, assertHostAllowed } from "../security/safe-egress";

export class PingChecker implements ICheckStrategy {
  readonly type = "ping" as const;

  constructor(private readonly timeoutSeconds = 10) {}

  async check(monitor: IMonitor, options: CheckOptions = {}): Promise<CheckResult> {
    // QA-029: defensa en profundidad para monitores que no pasaron por el schema de la API (CSV,
    // import de activos/respaldos): el target va como argumento al binario `ping`.
    if (!isHostOrIp(monitor.target)) {
      return { ok: false, ping: null, msg: "target inválido: debe ser un hostname o una IP" };
    }
    const rawLog = options.debug ? new RawDebugLogger() : undefined;
    rawLog?.log(`* Iniciando Ping ICMP hacia ${monitor.target} (timeout=${this.timeoutSeconds}s, sameHostAsAzkin=${monitor.sameHostAsAzkin === true})`);
    try {
      // El binario `ping` resuelve por su cuenta: se valida antes, con todas las direcciones.
      await assertHostAllowed(monitor.target);
    } catch (err) {
      if (err instanceof EgressBlockedError) return { ok: false, ping: null, msg: err.message };
    }
    try {
      const res = await pingPromise.probe(monitor.target, { timeout: this.timeoutSeconds });
      // QA-036: salida del ping (pérdida, RTT y stdout recortado) para la traza de debug.
      const raw = res as unknown as Record<string, unknown>;
      const outputText = typeof raw.output === "string" ? raw.output.slice(0, 2048) : null;
      if (rawLog) {
        rawLog.log(`* Ping resultado: alive=${res.alive} host=${String(raw.numeric_host ?? monitor.target)} loss=${String(raw.packetLoss ?? "?")} min/avg/max=${String(raw.min ?? "?")}/${String(raw.avg ?? "?")}/${String(raw.max ?? "?")} ms`);
        if (outputText) {
          for (const line of outputText.split(/\r?\n/).filter((l) => l.trim() !== "")) {
            rawLog.log(`< ping: ${line}`);
          }
        }
      }
      const detail = options.debug
        ? {
            ping: {
              alive: res.alive,
              host: raw.numeric_host ?? monitor.target,
              packetLoss: raw.packetLoss ?? null,
              min: raw.min ?? null,
              avg: raw.avg ?? null,
              max: raw.max ?? null,
              output: outputText,
            },
            rawLog: rawLog!.entries(),
          }
        : undefined;
      if (res.alive) {
        const time = typeof res.time === "number" ? res.time : Number(res.time);
        const ping = Number.isFinite(time) ? Math.round(time) : null;
        return { ok: true, ping, msg: `alive (${ping ?? "?"} ms)`, detail };
      }

      // Ver same-host-fallback.ts: un servicio en el mismo servidor que Azkin puede no
      // responder ICMP directamente vía su IP LAN desde dentro del contenedor. Solo con
      // `sameHostAsAzkin` marcado (QA-016): antes también para cualquier IP privada, y como el
      // servidor Docker siempre responde, todo equipo caído de la LAN quedaba UP.
      if (monitor.sameHostAsAzkin === true) {
        rawLog?.log(`* Reintento ping fallback hacia ${HOST_GATEWAY_HOSTNAME}…`);
        const fallback = await pingPromise.probe(HOST_GATEWAY_HOSTNAME, { timeout: 5 });
        rawLog?.log(`* Ping fallback: alive=${fallback.alive} time=${String(fallback.time ?? "?")} ms`);
        if (fallback.alive) {
          const time = typeof fallback.time === "number" ? fallback.time : Number(fallback.time);
          const ping = Number.isFinite(time) ? Math.round(time) : null;
          return {
            ok: true,
            ping,
            msg: `alive (${ping ?? "?"} ms, vía ${HOST_GATEWAY_HOSTNAME}, no alcanzable directamente desde el contenedor)`,
            detail,
          };
        }
      }

      return { ok: false, ping: null, msg: "host unreachable", detail };
    } catch (error) {
      const reason = error instanceof Error ? error.message : "ping failed";
      rawLog?.log(`* Error ejecutando ping: ${reason}`);
      return { ok: false, ping: null, msg: reason, detail: rawLog ? { rawLog: rawLog.entries() } : undefined };
    }
  }
}
