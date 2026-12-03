// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { CheckOptions, CheckResult, ICheckStrategy } from "../../application/ports/services/check-strategy";
import { RawDebugLogger } from "../../application/services/raw-debug-log";
import { IMonitor } from "../../domain/entities/monitor";
import { Resolver } from "dns/promises";
import { promise as pingPromise } from "ping";
import { getErrorMessage } from "../../application/services/get-error-message";

/**
 * Estrategia de chequeo para resoluciones DNS (DnsChecker).
 * Realiza una consulta dirigida a un resolver específico (ej: 8.8.8.8) para validar que
 * un hostname resuelva de forma correcta a un tipo de registro (A, AAAA, MX, TXT, CNAME).
 *
 * La consulta en sí es el criterio real de arriba/abajo (si resuelve, el servidor está bien).
 * Cuando falla, se hace un ping ICMP puntual al servidor solo para enriquecer el mensaje:
 * distingue "el host ni responde" (caída real del equipo/red) de "responde pero la consulta DNS
 * falla igual" (servicio colgado o mal configurado) — exactamente el caso que un monitor de Ping
 * normal no puede detectar por sí solo. Nota: se usa ICMP (igual que PingChecker) y no un sondeo
 * TCP al puerto 53 — se probó esa alternativa y en redes con un proxy/EDR que intercepta tráfico
 * al puerto 53 (común en entornos corporativos) daba "alcanzable" incluso contra IPs inexistentes,
 * un falso positivo inaceptable para esto.
 */
export class DnsChecker implements ICheckStrategy {
  readonly type = "dns" as const;

  constructor(
    private readonly timeoutMs = 15_000,
    private readonly reachabilityTimeoutSeconds = 5,
  ) {}

  async check(monitor: IMonitor, options: CheckOptions = {}): Promise<CheckResult> {
    const rawLog = options.debug ? new RawDebugLogger() : undefined;
    const result = await this.run(monitor, rawLog);
    // El detalle (registros devueltos) solo viaja en debug (QA-036).
    if (!options.debug) delete result.detail;
    return result;
  }

  private async run(monitor: IMonitor, rawLog?: RawDebugLogger): Promise<CheckResult> {
    const start = performance.now();
    const resolver = new Resolver();

    if (monitor.dnsResolver) {
      resolver.setServers([monitor.dnsResolver]);
    }

    const recordType = monitor.dnsRecordType || "A";
    rawLog?.log(`* Consulta DNS ${recordType} para "${monitor.target}" vía resolver ${monitor.dnsResolver ?? "sistema"} (timeout=${this.timeoutMs}ms)`);

    const promise = resolver.resolve(monitor.target, recordType);

    // Control de timeout de 15 segundos
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("timeout")), this.timeoutMs),
    );

    try {
      const records = await Promise.race([promise, timeoutPromise]);
      const ping = Math.round(performance.now() - start);
      const serialized = JSON.parse(JSON.stringify(records ?? []));
      rawLog?.log(`* DNS respuesta en ${ping} ms: ${JSON.stringify(serialized)}`);

      // QA-036: registros devueltos y servidor consultado, para la traza de debug.
      const detail = {
        dns: { resolver: monitor.dnsResolver ?? "sistema", query: monitor.target, recordType, ms: ping, records: serialized },
        ...(rawLog ? { rawLog: rawLog.entries() } : {}),
      };
      if (!records || (Array.isArray(records) && records.length === 0)) {
        return { ok: false, ping, msg: `No se encontraron registros del tipo ${recordType}`, detail };
      }

      // Devuelve éxito y una descripción ligera de los registros devueltos
      const count = Array.isArray(records) ? records.length : 1;
      return { ok: true, ping, msg: `Resuelto: ${count} registro(s) tipo ${recordType}`, detail };
    } catch (error) {
      const queryError = getErrorMessage(error, "resolución fallida");
      rawLog?.log(`* Consulta DNS falló: ${queryError}`);
      const msg = monitor.dnsResolver
        ? await this.describeFailure(monitor.dnsResolver, queryError)
        : queryError;
      if (monitor.dnsResolver) rawLog?.log(`* Sonda ICMP al resolver ${monitor.dnsResolver}: ${msg}`);
      const code = (error as { code?: unknown })?.code;
      return {
        ok: false,
        ping: null,
        msg,
        detail: {
          systemCode: typeof code === "string" ? code : null,
          dns: { resolver: monitor.dnsResolver ?? "sistema", query: monitor.target, recordType, error: queryError },
          ...(rawLog ? { rawLog: rawLog.entries() } : {}),
        },
      };
    }
  }

  /** Ante una consulta fallida, agrega el resultado de un ping ICMP al mensaje para indicar si el
   * problema es de alcance (host caído) o del propio servicio DNS (host vivo pero no resuelve).
   * No cambia el veredicto arriba/abajo — solo lo explica mejor. */
  private async describeFailure(host: string, queryError: string): Promise<string> {
    const reachable = await this.probeReachability(host, this.reachabilityTimeoutSeconds);
    return reachable
      ? `Servidor DNS alcanzable (responde ping), pero la consulta DNS falló — ${queryError}`
      : `Servidor DNS no alcanzable (sin respuesta a ping) — ${queryError}`;
  }

  private async probeReachability(host: string, timeoutSeconds: number): Promise<boolean> {
    try {
      const res = await pingPromise.probe(host, { timeout: timeoutSeconds });
      return res.alive;
    } catch {
      return false;
    }
  }
}
