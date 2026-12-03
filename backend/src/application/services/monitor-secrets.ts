// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
/** Campos de credenciales SNMP de un monitor que nunca deben viajar en texto plano fuera del
 * contexto de edición de un Admin (AZ-062) — mismo criterio que ya aplica
 * `notification-secrets.ts` a los secretos de canales de notificación. */
export const SENSITIVE_MONITOR_FIELDS = ["snmpCommunity", "snmpV3AuthKey", "snmpV3PrivKey"] as const;

/**
 * QA-019: quita las credenciales embebidas de una URL (`https://user:pass@host` → `https://host`).
 * Si el valor no es una URL válida (ej. un host o IP pelado de ping/puerto) se devuelve tal cual.
 */
export function stripUrlCredentials(target: string): string {
  if (!target.includes("@")) return target;
  try {
    const url = new URL(target);
    if (!url.username && !url.password) return target;
    url.username = "";
    url.password = "";
    return url.toString();
  } catch {
    return target;
  }
}

/** Cabeceras cuyo valor suele ser una credencial: se enmascaran en las trazas de debug (QA-036). */
const SENSITIVE_HEADER_PATTERN = /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-auth-token|x-federation-secret)$|token|secret|password|apikey|api-key/i;

/** Enmascara los valores de cabeceras sensibles; el resto se conserva tal cual. */
export function maskHeaderValues(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    out[key] = SENSITIVE_HEADER_PATTERN.test(key) ? "••••" : value;
  }
  return out;
}
