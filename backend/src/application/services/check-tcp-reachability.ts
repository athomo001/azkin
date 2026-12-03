// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import net from "net";
import { getErrorMessage } from "./get-error-message";

/**
 * Control de destinos salientes que inyecta la infraestructura (política de egress). La capa de
 * aplicación no conoce DNS ni la política: solo la aplica si se la pasan.
 */
export interface ConnectGuard {
  /** Lanza si `host` es una IP literal no permitida. */
  assertLiteral(host: string): void;
  /** `lookup` para `net.connect` que rechaza resoluciones no permitidas. */
  lookup: net.LookupFunction;
}

export interface TcpReachabilityResult {
  reachable: boolean;
  error?: string;
  latencyMs?: number;
}

/**
 * Chequeo de conectividad puro a nivel TCP (conecta el socket y listo, sin autenticar ni validar
 * nada de capa de aplicación) — usado para responder "¿llegamos o no?" antes de enrolar una
 * instancia federada, o para diagnosticar un par ya enrolado. Deliberadamente no usa HTTP/TLS: a
 * esta altura no hay certificado del par que validar, y evita ambigüedad de proxy/SPA en el
 * puerto web (ver `docs/ARCHITECTURE.md` §14).
 */
export function checkTcpReachability(
  host: string,
  port: number,
  timeoutMs = 5000,
  guard?: ConnectGuard,
): Promise<TcpReachabilityResult> {
  const start = Date.now();
  try {
    guard?.assertLiteral(host);
  } catch (err) {
    return Promise.resolve({ reachable: false, error: getErrorMessage(err) });
  }
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port, timeout: timeoutMs, ...(guard ? { lookup: guard.lookup } : {}) });

    const finish = (result: TcpReachabilityResult): void => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(result);
    };

    socket.once("connect", () => finish({ reachable: true, latencyMs: Date.now() - start }));
    socket.once("timeout", () =>
      finish({ reachable: false, error: "Tiempo de espera agotado (posible firewall bloqueando el puerto)" }),
    );
    socket.once("error", (err) => finish({ reachable: false, error: getErrorMessage(err) }));
  });
}
