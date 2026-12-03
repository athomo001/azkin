// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { DebugTrace, TraceDetail } from '../services/debug.service';

export const TRACE_STATUS_COLORS: Record<string, string> = {
  UP: '#10b981',
  DOWN: '#f43f5e',
  PENDING: '#f59e0b',
  DEGRADED: '#f97316',
  MAINTENANCE: '#0ea5e9',
};

/**
 * QA-035/036: convierte el detalle de una traza (DNS, conexión, TLS, HTTP, ping…) en filas
 * "etapa → valor" legibles. Compartido por el panel de debug y el modal de "Probar ahora".
 */
export function describeTraceStages(d: DebugTrace): { label: string; value: string }[] {
  const det: TraceDetail = d.result.detail ?? {};
  const out: { label: string; value: string }[] = [];
  const push = (label: string, value: unknown) => {
    if (value !== undefined && value !== null && value !== '') out.push({ label, value: typeof value === 'object' ? JSON.stringify(value) : String(value) });
  };
  const dns = det['stages']?.['dns'];
  if (dns) push('DNS', dns.skipped ? 'omitido (el objetivo es una IP)' : dns.ok ? `${dns.ms} ms → ${(dns.addresses ?? []).join(', ')}` : `error: ${dns.error}`);
  if (det['connectionsBefore']) push('Conexiones abiertas al host (antes)', `${det['connectionsBefore'].connected} (ocupadas ${det['connectionsBefore'].running ?? 0})`);
  const resp = det['response'];
  if (Array.isArray(det['redirects']) && det['redirects'].length > 0) {
    push(
      'Redirecciones',
      det['redirects'].map((r) => `#${r.hop} ${r.status} → ${r.to} (${r.ms} ms)`).join(' | '),
    );
  }
  if (resp) {
    push('HTTP', `${resp.status} ${resp.statusText}`);
    push('URL final', resp.redirected ? `${resp.finalUrl} (con redirecciones)` : resp.finalUrl);
    push('Primer byte (incluye TCP + TLS)', `${resp.ttfbMs} ms`);
    if (resp.totalMs !== undefined) push('Total', `${resp.totalMs} ms`);
  }
  const tls = det['tls'];
  if (tls) {
    push('TLS', `${tls.protocol ?? '?'} · ${tls.cipher ?? '?'}`);
    push('Certificado', `${tls.subject ?? '?'} · emisor ${tls.issuer ?? '?'}`);
    push('Vence', tls.validTo);
    push('Válido para el contenedor', tls.authorized ? 'sí' : `no — ${tls.authorizationError ?? ''}${tls.selfSigned ? ' (autofirmado)' : ''}`);
  }
  if (det['keyword']) push('Keyword', `"${det['keyword'].keyword}" ${det['keyword'].found ? 'encontrada' : 'no encontrada'} (${det['keyword'].method})`);
  if (det['body']) push('Body (primeros 2 KB)', `${(det['body'].snippet ?? '').slice(0, 300)}${det['body'].truncated || (det['body'].snippet ?? '').length > 300 ? '…' : ''}`);
  if (det['ping']) push('Ping', `vivo: ${det['ping'].alive} · pérdida ${det['ping'].packetLoss}% · min/avg/max ${det['ping'].min}/${det['ping'].avg}/${det['ping'].max} ms`);
  if (det['connection']) push('Conexión', `${det['connection'].host}:${det['connection'].port}/${det['connection'].protocol} · ${det['connection'].ok ? 'OK' : 'falló'} en ${det['connection'].ms} ms ${det['connection'].code ?? ''}`);
  if (det['dns']) push('Consulta DNS', `${det['dns'].query} (${det['dns'].recordType}) vía ${det['dns'].resolver}${det['dns'].error ? ' — ' + det['dns'].error : ''}`);
  if (det['snmp']) push('SNMP', `${det['snmp'].target}:${det['snmp'].port} ${det['snmp'].version} OID ${det['snmp'].oid}`);
  if (det['hostGatewayFallback']) push('Reintento vía host.docker.internal', det['hostGatewayFallback']);
  if (det['error']?.chain) push('Cadena de error', det['error'].chain.map((c) => `${c.code ?? ''} ${c.message}`.trim()).join(' ← '));
  if (det['systemCode']) push('Código de sistema', det['systemCode']);
  return out;
}

/** Devuelve el log cronológico en bruto (`detail.rawLog`) como texto multilínea listo para mostrar. */
export function extractRawDebugLog(d: DebugTrace): string {
  const lines = d.result.detail?.['rawLog'];
  if (!Array.isArray(lines) || lines.length === 0) return '';
  return lines.map((line) => String(line)).join('\n');
}

/** QA-035: sugerencia por código de error (espejo de backend/src/application/services/check-error-code.ts). */
export const ERROR_CODE_HINTS: Record<string, string> = {
  DNS: 'El nombre no resuelve desde el servidor de Azkin. Revisa el hostname o el DNS que usa el contenedor.',
  CONN_REFUSED: 'El host responde pero el puerto rechaza la conexión: el servicio está detenido o escucha en otro puerto.',
  CONN_RESET: 'La conexión se cortó a mitad de camino. En BMCs (iLO/XCC/iDRAC) y Proxmox suele indicar saturación: sube el intervalo y los reintentos.',
  TIMEOUT: 'No hubo respuesta dentro del tiempo límite: equipo lento, saturado o un firewall que descarta paquetes.',
  HOST_UNREACHABLE: 'No hay ruta hacia el host desde el servidor de Azkin (red, VLAN o firewall).',
  TLS_SELF_SIGNED: 'Certificado autofirmado o de CA interna. Activa «Ignorar validación de certificado SSL/TLS» si es un equipo interno.',
  TLS_EXPIRED: 'El certificado del servidor está vencido.',
  TLS_HOSTNAME: 'El certificado no corresponde al nombre/IP usado.',
  TLS_OTHER: 'Fallo en el handshake TLS.',
  HTTP_4XX: 'El servidor respondió con un error de cliente (401/403/404…).',
  HTTP_5XX: 'El servidor respondió con un error interno (5xx).',
  KEYWORD: 'La respuesta no cumple la regla de palabra clave configurada.',
  LATENCY: 'Respondió, pero más lento que el umbral de degradación.',
  ISP_OUTAGE: 'Posible corte de Internet del servidor de Azkin.',
  INVALID_TARGET: 'El objetivo configurado no es válido para este tipo de monitor.',
  BLOCKED_TARGET: 'El destino está bloqueado por la política de red de Azkin (metadata de la nube, red interna del contenedor o un rango bloqueado por el administrador). Ver AZKIN_EGRESS_* en el .env.',
  UNKNOWN: 'Fallo no clasificado: revisa el mensaje completo.',
};
