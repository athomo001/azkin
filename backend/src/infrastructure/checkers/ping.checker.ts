// Azkin — Autor: Athan Espinoza (GitHub: athomo001)
import { promise as pingPromise } from "ping";
import { CheckOptions, CheckResult, ICheckStrategy } from "../../application/ports/services/check-strategy";
import { IMonitor } from "../../domain/entities/monitor";
import { HOST_GATEWAY_HOSTNAME } from "./same-host-fallback";
import { isHostOrIp } from "../../application/services/target-validation";

export class PingChecker implements ICheckStrategy {
  readonly type = "ping" as const;

  constructor(private readonly timeoutSeconds = 10) {}

  async check(monitor: IMonitor, options: CheckOptions = {}): Promise<CheckResult> {
    // QA-029: defensa en profundidad para monitores que no pasaron por el schema de la API (CSV,
    // import de activos/respaldos): el target va como argumento al binario `ping`.
    if (!isHostOrIp(monitor.target)) {
      return { ok: false, ping: null, msg: "target inválido: debe ser un hostname o una IP" };
    }
    try {
      const res = await pingPromise.probe(monitor.target, { timeout: this.timeoutSeconds });
      // QA-036: salida del ping (pérdida, RTT y stdout recortado) para la traza de debug.
      const raw = res as unknown as Record<string, unknown>;
      const detail = options.debug
        ? {
            ping: {
              alive: res.alive,
              host: raw.numeric_host ?? monitor.target,
              packetLoss: raw.packetLoss ?? null,
              min: raw.min ?? null,
              avg: raw.avg ?? null,
              max: raw.max ?? null,
              output: typeof raw.output === "string" ? raw.output.slice(0, 2048) : null,
            },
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
        const fallback = await pingPromise.probe(HOST_GATEWAY_HOSTNAME, { timeout: 5 });
        if (fallback.alive) {
          const time = typeof fallback.time === "number" ? fallback.time : Number(fallback.time);
          const ping = Number.isFinite(time) ? Math.round(time) : null;
          return {
            ok: true,
            ping,
            msg: `alive (${ping ?? "?"} ms, vía ${HOST_GATEWAY_HOSTNAME}, no alcanzable directamente desde el contenedor)`,
          };
        }
      }

      return { ok: false, ping: null, msg: "host unreachable", detail };
    } catch (error) {
      const reason = error instanceof Error ? error.message : "ping failed";
      return { ok: false, ping: null, msg: reason };
    }
  }
}
