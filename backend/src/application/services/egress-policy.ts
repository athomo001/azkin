// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import net from "net";
import { extractTargetHost } from "./is-lan-target";

/**
 * Qué destinos puede contactar el backend (checkers, webhooks, federación). Monitorear la LAN es
 * el propósito del producto, así que por defecto solo se bloquea lo que nunca es un objetivo
 * legítimo; el resto lo decide el operador.
 */
export interface EgressPolicy {
  /** 127.0.0.0/8 y ::1. En Docker apunta al propio contenedor, no al servidor. */
  blockLoopback: boolean;
  /** RFC 1918, CGNAT (100.64.0.0/10) y ULA (fc00::/7). Para instancias que no monitorean una LAN. */
  blockPrivate: boolean;
  /** Red del propio contenedor (azkin-db, backend). `host.docker.internal` queda exento. */
  internalCidrs: string[];
  /** CIDRs adicionales del operador (AZKIN_EGRESS_BLOCKED_CIDRS). Sin excepciones. */
  extraCidrs: string[];
}

export const PERMISSIVE_EGRESS_POLICY: EgressPolicy = {
  blockLoopback: false,
  blockPrivate: false,
  internalCidrs: [],
  extraCidrs: [],
};

interface Range {
  cidr: string;
  reason: string;
}

const ALWAYS_BLOCKED: Range[] = [
  { cidr: "0.0.0.0/8", reason: "dirección no especificada" },
  { cidr: "169.254.0.0/16", reason: "link-local / metadata de la nube" },
  { cidr: "100.100.100.200/32", reason: "metadata de la nube" },
  { cidr: "224.0.0.0/4", reason: "multicast" },
  { cidr: "240.0.0.0/4", reason: "reservada / broadcast" },
  { cidr: "::/128", reason: "dirección no especificada" },
  { cidr: "fe80::/10", reason: "link-local" },
  { cidr: "fd00:ec2::254/128", reason: "metadata de la nube" },
  { cidr: "ff00::/8", reason: "multicast" },
];

const LOOPBACK: Range[] = [
  { cidr: "127.0.0.0/8", reason: "loopback" },
  { cidr: "::1/128", reason: "loopback" },
];

const PRIVATE: Range[] = [
  { cidr: "10.0.0.0/8", reason: "red privada" },
  { cidr: "172.16.0.0/12", reason: "red privada" },
  { cidr: "192.168.0.0/16", reason: "red privada" },
  { cidr: "100.64.0.0/10", reason: "red privada (CGNAT)" },
  { cidr: "fc00::/7", reason: "red privada (ULA)" },
];

/** true si `value` es un CIDR IPv4/IPv6 bien formado (ej. "10.20.0.0/16", "2001:db8::/32"). */
export function isValidCidr(value: string): boolean {
  const [addr, prefixText, ...rest] = value.trim().split("/");
  if (rest.length > 0 || prefixText === undefined || !/^\d{1,3}$/.test(prefixText)) return false;
  const family = net.isIP(addr);
  const prefix = Number(prefixText);
  return (family === 4 && prefix <= 32) || (family === 6 && prefix <= 128);
}

function compile(ranges: Range[]): { list: net.BlockList; reason: string }[] {
  return ranges.filter((r) => isValidCidr(r.cidr)).map((r) => {
    const [addr, prefix] = r.cidr.split("/");
    const list = new net.BlockList();
    list.addSubnet(addr, Number(prefix), net.isIPv6(addr) ? "ipv6" : "ipv4");
    return { list, reason: r.reason };
  });
}

const ALWAYS_COMPILED = compile(ALWAYS_BLOCKED);
const LOOPBACK_COMPILED = compile(LOOPBACK);
const PRIVATE_COMPILED = compile(PRIVATE);

/**
 * Lleva una IP a la forma con la que se compara: sin corchetes ni zona (`%eth0`), y las IPv6 que
 * en realidad transportan una IPv4 (`::ffff:169.254.169.254`, `::ffff:a9fe:a9fe`, NAT64
 * `64:ff9b::a9fe:a9fe`) convertidas a esa IPv4. Devuelve null si no es una IP.
 */
export function normalizeIp(raw: string): string | null {
  let ip = raw.trim();
  if (ip.startsWith("[") && ip.endsWith("]")) ip = ip.slice(1, -1);
  const zone = ip.indexOf("%");
  if (zone >= 0) ip = ip.slice(0, zone);
  const family = net.isIP(ip);
  if (family === 4) return ip;
  if (family !== 6) return null;

  const lower = ip.toLowerCase();
  for (const prefix of ["::ffff:", "64:ff9b::"]) {
    if (!lower.startsWith(prefix)) continue;
    const tail = lower.slice(prefix.length);
    if (net.isIPv4(tail)) return tail;
    const hex = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(tail);
    if (hex) {
      const high = parseInt(hex[1], 16);
      const low = parseInt(hex[2], 16);
      return [high >> 8, high & 0xff, low >> 8, low & 0xff].join(".");
    }
  }
  return lower;
}

function match(ip: string, compiled: { list: net.BlockList; reason: string }[]): string | null {
  const type = net.isIPv6(ip) ? "ipv6" : "ipv4";
  for (const entry of compiled) {
    if (entry.list.check(ip, type)) return entry.reason;
  }
  return null;
}

const policyCache = new WeakMap<EgressPolicy, { internal: ReturnType<typeof compile>; extra: ReturnType<typeof compile> }>();

function compiledFor(policy: EgressPolicy) {
  let entry = policyCache.get(policy);
  if (!entry) {
    entry = {
      internal: compile(policy.internalCidrs.map((cidr) => ({ cidr, reason: "red interna de Azkin" }))),
      extra: compile(policy.extraCidrs.map((cidr) => ({ cidr, reason: "bloqueada por el administrador" }))),
    };
    policyCache.set(policy, entry);
  }
  return entry;
}

export interface EgressCheckOptions {
  /** El destino es `host.docker.internal`: se omiten loopback y la red interna del contenedor. */
  isHostGateway?: boolean;
}

/**
 * Motivo por el que `ip` no se puede contactar bajo `policy`, o null si está permitida. Lo que no
 * es una IP válida se rechaza: este chequeo se hace sobre direcciones ya resueltas.
 */
export function egressBlockReason(ip: string, policy: EgressPolicy, options: EgressCheckOptions = {}): string | null {
  const normalized = normalizeIp(ip);
  if (!normalized) return "dirección inválida";

  const always = match(normalized, ALWAYS_COMPILED);
  if (always) return always;

  if (!options.isHostGateway) {
    if (policy.blockLoopback) {
      const loopback = match(normalized, LOOPBACK_COMPILED);
      if (loopback) return loopback;
    }
    const internal = match(normalized, compiledFor(policy).internal);
    if (internal) return internal;
  }

  if (policy.blockPrivate) {
    const priv = match(normalized, PRIVATE_COMPILED);
    if (priv) return priv;
  }

  return match(normalized, compiledFor(policy).extra);
}

/** Mensaje uniforme para checkers y errores de validación. */
export function describeBlockedEgress(target: string, reason: string): string {
  return `destino bloqueado por la política de red: ${target} (${reason})`;
}

/**
 * Para validar al guardar: si el objetivo (URL o host) es una IP literal que se bloquea siempre,
 * devuelve el motivo. Los hostnames y los rangos que dependen del despliegue se validan al
 * conectar, con la política activa.
 */
export function alwaysBlockedTargetReason(target: string): string | null {
  const host = extractTargetHost(target);
  if (!host || !normalizeIp(host)) return null;
  return egressBlockReason(host, PERMISSIVE_EGRESS_POLICY);
}
