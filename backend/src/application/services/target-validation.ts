// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import net from "net";

/** Etiqueta DNS: alfanumérica, puede tener guiones en el medio, 1–63 caracteres. */
const HOST_LABEL = /^(?!-)[a-zA-Z0-9-]{1,63}(?<!-)$/;

/**
 * QA-029: un objetivo de ping/puerto/DNS/SNMP debe ser una IP o un hostname válido. El `target` se
 * pasa como argumento a procesos del sistema (ej. el binario `ping`, vía spawn sin shell): un valor
 * que empiece con `-` se interpretaría como una opción del comando (inyección de argumentos).
 */
export function isHostOrIp(value: string): boolean {
  if (!value || value.startsWith("-")) return false;
  if (net.isIP(value) !== 0) return true;
  // IPv6 entre corchetes, como se escribe en URLs.
  if (value.startsWith("[") && value.endsWith("]") && net.isIPv6(value.slice(1, -1))) return true;
  const host = value.endsWith(".") ? value.slice(0, -1) : value;
  if (host.length === 0 || host.length > 253) return false;
  return host.split(".").every((label) => HOST_LABEL.test(label));
}

/** Tipos de monitor cuyo `target` es un host o IP (no una URL). */
export const HOST_TARGET_TYPES = new Set(["ping", "port", "dns", "snmp"]);
