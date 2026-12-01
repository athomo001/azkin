// Azkin — Autor: Athan Espinoza (GitHub: athomo001)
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
