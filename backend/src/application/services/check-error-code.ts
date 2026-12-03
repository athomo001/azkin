// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial

/**
 * QA-035: tipo de fallo estructurado de un chequeo, además del mensaje libre. Permite agrupar,
 * filtrar y sugerir una acción concreta en la UI en vez de obligar a interpretar el texto.
 */
export type CheckErrorCode =
  | "DNS"
  | "CONN_REFUSED"
  | "CONN_RESET"
  | "TIMEOUT"
  | "HOST_UNREACHABLE"
  | "TLS_SELF_SIGNED"
  | "TLS_EXPIRED"
  | "TLS_HOSTNAME"
  | "TLS_OTHER"
  | "HTTP_4XX"
  | "HTTP_5XX"
  | "KEYWORD"
  | "LATENCY"
  | "ISP_OUTAGE"
  | "INVALID_TARGET"
  | "BLOCKED_TARGET"
  | "UNKNOWN";

export const ERROR_CODE_HINTS: Record<CheckErrorCode, string> = {
  DNS: "El nombre no resuelve desde el servidor de Azkin. Revisa el hostname o el DNS que usa el contenedor.",
  CONN_REFUSED: "El host responde pero el puerto rechaza la conexión: el servicio está detenido o escucha en otro puerto.",
  CONN_RESET:
    "La conexión se cortó a mitad de camino. En BMCs (iLO/XCC/iDRAC) y Proxmox suele indicar saturación de conexiones: sube el intervalo y los reintentos.",
  TIMEOUT: "No hubo respuesta dentro del tiempo límite. Puede ser un equipo lento, saturado o un firewall que descarta paquetes.",
  HOST_UNREACHABLE: "No hay ruta hacia el host desde el servidor de Azkin (red, VLAN o firewall).",
  TLS_SELF_SIGNED: "Certificado autofirmado o de una CA interna. Activa «Ignorar validación de certificado SSL/TLS» si es un equipo interno.",
  TLS_EXPIRED: "El certificado del servidor está vencido. Renuévalo, o activa «Ignorar TLS» temporalmente.",
  TLS_HOSTNAME: "El certificado no corresponde al nombre/IP usado. Usa el nombre del certificado o activa «Ignorar TLS».",
  TLS_OTHER: "Fallo en el handshake TLS. Revisa la versión de TLS y el certificado del servidor.",
  HTTP_4XX: "El servidor respondió con un error de cliente (401/403/404…). Revisa la URL, cabeceras o autenticación.",
  HTTP_5XX: "El servidor respondió con un error interno (5xx): la aplicación está fallando.",
  KEYWORD: "La respuesta llegó pero no cumple la regla de palabra clave configurada.",
  LATENCY: "Respondió, pero más lento que el umbral de degradación.",
  ISP_OUTAGE: "Posible corte de Internet del propio servidor de Azkin al momento del chequeo.",
  INVALID_TARGET: "El objetivo configurado no es válido para este tipo de monitor.",
  BLOCKED_TARGET: "El destino está bloqueado por la política de red de Azkin (metadata de la nube, red interna del contenedor o un rango bloqueado por el administrador). Ver AZKIN_EGRESS_* en el .env.",
  UNKNOWN: "Fallo no clasificado: revisa el mensaje completo y la traza.",
};

/**
 * Clasifica un resultado fallido a partir de su mensaje y, si existe, del código de sistema
 * (`ECONNREFUSED`, `CERT_HAS_EXPIRED`…) que reporta el checker en su detalle.
 */
export function classifyCheckError(input: { msg: string | null; systemCode?: string | null; httpStatus?: number | null }): CheckErrorCode {
  const code = (input.systemCode ?? "").toUpperCase();
  const msg = (input.msg ?? "").toLowerCase();

  if (code === "EGRESS_BLOCKED" || msg.startsWith("destino bloqueado")) return "BLOCKED_TARGET";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN" || msg.includes("enotfound") || msg.includes("getaddrinfo")) return "DNS";
  if (code === "ECONNREFUSED" || msg.includes("econnrefused") || msg.includes("connection refused")) return "CONN_REFUSED";
  if (
    code === "ECONNRESET" ||
    code === "UND_ERR_SOCKET" ||
    msg.includes("econnreset") ||
    msg.includes("socket hang up") ||
    msg.includes("other side closed")
  )
    return "CONN_RESET";
  if (code === "EHOSTUNREACH" || code === "ENETUNREACH" || msg.includes("unreachable")) return "HOST_UNREACHABLE";
  if (
    code === "DEPTH_ZERO_SELF_SIGNED_CERT" ||
    code === "SELF_SIGNED_CERT_IN_CHAIN" ||
    code === "UNABLE_TO_VERIFY_LEAF_SIGNATURE" ||
    code === "UNABLE_TO_GET_ISSUER_CERT_LOCALLY" ||
    msg.includes("self-signed") ||
    msg.includes("self signed") ||
    msg.includes("unable to verify")
  )
    return "TLS_SELF_SIGNED";
  if (code === "CERT_HAS_EXPIRED" || msg.includes("certificate has expired")) return "TLS_EXPIRED";
  if (code === "ERR_TLS_CERT_ALTNAME_INVALID" || msg.includes("altnames") || msg.includes("hostname/ip does not match")) return "TLS_HOSTNAME";
  if (code.startsWith("ERR_SSL") || code.startsWith("ERR_TLS") || msg.includes("ssl") || msg.includes("tls")) return "TLS_OTHER";
  if (
    code === "ETIMEDOUT" ||
    code === "UND_ERR_CONNECT_TIMEOUT" ||
    code === "UND_ERR_HEADERS_TIMEOUT" ||
    msg === "timeout" ||
    msg.includes("timed out") ||
    msg.includes("timeout")
  )
    return "TIMEOUT";
  if (msg.startsWith("keyword")) return "KEYWORD";
  if (msg.startsWith("latencia alta")) return "LATENCY";
  if (msg.startsWith("target inválido")) return "INVALID_TARGET";

  const status = input.httpStatus ?? Number.parseInt(msg.match(/^(?:cloudflare: error de origen \()?(\d{3})\b/)?.[1] ?? "", 10);
  if (Number.isFinite(status)) {
    if (status >= 500) return "HTTP_5XX";
    if (status >= 400) return "HTTP_4XX";
  }
  if (msg.includes("host unreachable")) return "HOST_UNREACHABLE";
  return "UNKNOWN";
}
