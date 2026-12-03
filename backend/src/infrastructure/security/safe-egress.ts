// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import dgram from "dgram";
import dns from "dns";
import fs from "fs";
import net from "net";
import os from "os";
import { Agent, buildConnector, fetch as undiciFetch } from "undici";
import {
  EgressPolicy,
  PERMISSIVE_EGRESS_POLICY,
  describeBlockedEgress,
  egressBlockReason,
  normalizeIp,
} from "../../application/services/egress-policy";
import { HOST_GATEWAY_HOSTNAME } from "../checkers/same-host-fallback";

/**
 * Toda conexión saliente hacia un destino que elige un usuario (checkers, webhooks, federación)
 * pasa por aquí. La política se aplica sobre la IP YA RESUELTA y la conexión se abre contra esa
 * misma IP, así que no se puede evadir con DNS rebinding, redirecciones ni IPs ofuscadas.
 *
 * La política es de proceso: se fija una vez al arrancar (`configureEgressPolicy`).
 */

export class EgressBlockedError extends Error {
  readonly code = "EGRESS_BLOCKED";

  constructor(target: string, reason: string) {
    super(describeBlockedEgress(target, reason));
    this.name = "EgressBlockedError";
  }
}

let activePolicy: EgressPolicy = PERMISSIVE_EGRESS_POLICY;

export function configureEgressPolicy(policy: EgressPolicy): void {
  activePolicy = policy;
}

export function getEgressPolicy(): EgressPolicy {
  return activePolicy;
}

/** true si el proceso corre dentro de un contenedor Docker. */
export function isRunningInContainer(): boolean {
  return fs.existsSync("/.dockerenv");
}

/** Subredes de las interfaces del propio proceso (en Docker: la red del compose). */
export function localInterfaceCidrs(): string[] {
  const cidrs = new Set<string>();
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.internal || !entry.cidr) continue;
      if (entry.family === "IPv6" && entry.address.toLowerCase().startsWith("fe80")) continue;
      cidrs.add(entry.cidr);
    }
  }
  return [...cidrs];
}

function isHostGateway(hostname: string): boolean {
  return hostname.toLowerCase() === HOST_GATEWAY_HOSTNAME;
}

/** Lanza EgressBlockedError si `address` (IP) no se puede contactar. */
export function assertAddressAllowed(address: string, hostname = address): void {
  const reason = egressBlockReason(address, activePolicy, { isHostGateway: isHostGateway(hostname) });
  if (reason) throw new EgressBlockedError(hostname === address ? address : `${hostname} → ${address}`, reason);
}

/**
 * Reemplazo de `dns.lookup` para `net.connect`, `tls.connect` y `dgram`: resuelve, rechaza si
 * CUALQUIERA de las direcciones está bloqueada (evita alternar entre una IP pública y una interna)
 * y entrega la resolución validada para que el socket se conecte justo a esa IP.
 */
export const safeLookup = ((
  hostname: string,
  optionsOrCallback: dns.LookupOptions | number | ((...args: unknown[]) => void),
  maybeCallback?: (...args: unknown[]) => void,
): void => {
  // Formas de llamada: (host, opciones, cb) en net/tls, (host, familia, cb) en dgram, (host, cb).
  const callback = (typeof optionsOrCallback === "function" ? optionsOrCallback : maybeCallback)!;
  const options: dns.LookupOptions =
    typeof optionsOrCallback === "number"
      ? { family: optionsOrCallback }
      : typeof optionsOrCallback === "object" && optionsOrCallback !== null
        ? optionsOrCallback
        : {};
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err);
    const list = addresses as dns.LookupAddress[];
    try {
      for (const entry of list) assertAddressAllowed(entry.address, hostname);
    } catch (blocked) {
      return callback(blocked);
    }
    if (options?.all) return callback(null, list);
    return callback(null, list[0].address, list[0].family);
  });
}) as unknown as net.LookupFunction;

const UNSPECIFIED_BIND_ADDRESSES = new Set(["0.0.0.0", "::"]);

/**
 * `lookup` para `dgram.createSocket`. dgram también lo llama para el bind implícito del socket
 * (`0.0.0.0` / `::`), que no es un destino: esa resolución se deja pasar. Un DESTINO `0.0.0.0`
 * sigue bloqueado porque los checkers validan la IP literal del destino antes de enviar.
 */
export const safeUdpLookup = ((hostname: string, ...rest: unknown[]): void => {
  if (UNSPECIFIED_BIND_ADDRESSES.has(hostname)) {
    (dns.lookup as (...args: unknown[]) => void)(hostname, ...rest);
    return;
  }
  (safeLookup as unknown as (...args: unknown[]) => void)(hostname, ...rest);
}) as unknown as NonNullable<dgram.SocketOptions["lookup"]>;

/**
 * Para destinos que son una IP literal: `net.connect` no llama a `lookup` en ese caso, así que
 * hay que validarlos antes. Un hostname se deja pasar (lo valida `safeLookup`).
 */
export function assertLiteralAllowed(host: string): void {
  const ip = normalizeIp(host);
  if (ip) assertAddressAllowed(ip, host.replace(/^\[|\]$/g, ""));
}

/**
 * Valida un destino que no se conecta por un socket propio (ej. el binario `ping`): resuelve y
 * comprueba todas sus direcciones.
 */
export async function assertHostAllowed(host: string): Promise<void> {
  if (normalizeIp(host)) return assertLiteralAllowed(host);
  const addresses = await dns.promises.lookup(host, { all: true });
  for (const entry of addresses) assertAddressAllowed(entry.address, host);
}

/** Conector de undici que aplica la política en cada conexión, incluidas las de cada redirección. */
export function createSafeConnector(tlsOptions: buildConnector.BuildOptions = {}): buildConnector.connector {
  const base = buildConnector({ ...tlsOptions, lookup: safeLookup } as buildConnector.BuildOptions);
  return (options, callback) => {
    try {
      assertLiteralAllowed(options.hostname);
    } catch (blocked) {
      callback(blocked as Error, null);
      return;
    }
    base(options, callback);
  };
}

export interface SafeAgentOptions {
  tls?: buildConnector.BuildOptions;
  keepAliveTimeout?: number;
  connections?: number;
}

export function createSafeAgent(options: SafeAgentOptions = {}): Agent {
  return new Agent({
    connect: createSafeConnector(options.tls),
    ...(options.keepAliveTimeout !== undefined ? { keepAliveTimeout: options.keepAliveTimeout } : {}),
    ...(options.connections !== undefined ? { connections: options.connections } : {}),
  });
}

/** Dispatcher por defecto para peticiones HTTP salientes hacia destinos elegidos por usuarios. */
export const safeDispatcher = createSafeAgent();

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/**
 * `fetch` con la política de salida aplicada. Usa el fetch de undici (no el global de Node): el
 * global trae su propia copia interna de undici y no acepta un dispatcher de la versión instalada.
 */
export const safeFetch: FetchLike = (input, init) =>
  undiciFetch(input, { ...(init as object), dispatcher: safeDispatcher }) as unknown as Promise<Response>;
