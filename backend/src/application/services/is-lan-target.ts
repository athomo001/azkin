// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
/**
 * QA-032: decide si el objetivo de un monitor está en la red local (o es el propio servidor).
 * Para estos objetivos el estado de la salida a Internet es irrelevante: un fallo NO debe
 * atribuirse a un "ISP Outage" ni suprimir la alerta por esa razón.
 */

const LAN_SUFFIXES = [".local", ".lan", ".internal", ".localdomain", ".home.arpa", ".intranet"];

/** Host (sin puerto ni corchetes) de un target que puede ser URL (`https://h:8006/`) o host suelto. */
export function extractTargetHost(target: string | undefined | null): string {
  const raw = (target ?? "").trim();
  if (!raw) return "";
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    try {
      return new URL(raw).hostname.replace(/^\[|\]$/g, "").toLowerCase();
    } catch {
      return "";
    }
  }
  // Host suelto: IPv6 sin corchetes se deja tal cual; "host:puerto" se recorta.
  if (raw.startsWith("[")) return raw.slice(1, raw.indexOf("]") > 0 ? raw.indexOf("]") : undefined).toLowerCase();
  const colonCount = (raw.match(/:/g) ?? []).length;
  return (colonCount === 1 ? raw.split(":")[0] : raw).toLowerCase();
}

function isPrivateOrLocalIpv4(host: string): boolean {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return false;
  const octets = match.slice(1, 5).map(Number);
  if (octets.some((n) => n > 255)) return false;
  const [a, b] = octets;
  return (
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a === 127 ||
    (a === 169 && b === 254) || // link-local
    (a === 100 && b >= 64 && b <= 127) // CGNAT (RFC 6598), típico de VPN tipo Tailscale
  );
}

function isLocalIpv6(host: string): boolean {
  if (!host.includes(":")) return false;
  return host === "::1" || /^f[cd][0-9a-f]{2}:/.test(host) || /^fe[89ab][0-9a-f]:/.test(host);
}

export function isLanTarget(monitor: { target?: string | null; sameHostAsAzkin?: boolean | null }): boolean {
  if (monitor.sameHostAsAzkin === true) return true;
  const host = extractTargetHost(monitor.target);
  if (!host) return false;
  if (host === "localhost" || host === "host.docker.internal") return true;
  if (isPrivateOrLocalIpv4(host) || isLocalIpv6(host)) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return false; // IPv4 pública
  if (!host.includes(".") && !host.includes(":")) return true; // nombre de una sola etiqueta (NetBIOS/DNS interno)
  return LAN_SUFFIXES.some((suffix) => host.endsWith(suffix));
}
