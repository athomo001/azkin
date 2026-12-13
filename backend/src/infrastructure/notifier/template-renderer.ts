// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { logger } from "../logger";
import { CveNotificationEvent } from "../../application/ports/services/notifier";

export interface TemplateContext {
  [key: string]: string;
  monitor: string;
  monitorId: string;
  monitorType: string;
  url: string;
  status: string;
  previousStatus: string;
  datetime: string;
  httpCode: string;
  ping: string;
  detail: string;
}

const VARIABLE_PATTERN = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

/**
 * Sustituye variables `{{variable}}` de una plantilla contra un contexto tipado.
 * Si una variable no existe en el contexto, se deja intacta y se registra un warning
 * (no debe romper el envío global de la alerta).
 *
 * `escapeValue` permite escapar cada valor sustituido según el formato de
 * destino de la plantilla — ej. `escapeJsonStringValue` para plantillas de webhook (el texto
 * completo ya es JSON serializado, así que un valor con comillas/backslashes rompería o
 * adulteraría la estructura) o `escapeTelegramMarkdown` para plantillas enviadas con
 * `parse_mode: "Markdown"`. Por defecto no escapa nada (`String(value)`), igual que antes —
 * el comportamiento de los llamadores existentes no cambia si no lo pasan.
 */
export function renderTemplate(
  template: string,
  context: Readonly<Record<string, string>>,
  escapeValue: (raw: string) => string = String,
): string {
  return template.replace(VARIABLE_PATTERN, (match, key: string) => {
    if (Object.prototype.hasOwnProperty.call(context, key)) {
      return escapeValue(String(context[key]));
    }
    logger.warn(`[Plantillas] Variable desconocida "${key}" en plantilla de notificación`);
    return match;
  });
}

/**
 * Escapa un valor para insertarlo como contenido de un string JSON ya serializado —
 * usado al renderizar la plantilla de un canal tipo webhook, cuyo `body` es el JSON completo con
 * `{{var}}` como placeholders dentro de valores string. `JSON.stringify` produce el string
 * entrecomillado; se recortan las comillas externas porque la plantilla ya las trae.
 */
export function escapeJsonStringValue(raw: string): string {
  return JSON.stringify(raw).slice(1, -1);
}

/** Caracteres especiales del Markdown "clásico" (no MarkdownV2) que usa Telegram `parse_mode:
 * "Markdown"` — escaparlos evita que un nombre de monitor/mensaje con `_`, `*`, `` ` `` o `[`
 * rompa el formato o simule un link falso dentro de la alerta. */
export function escapeTelegramMarkdown(raw: string): string {
  return raw.replace(/([_*`[])/g, "\\$1");
}

export function sampleTemplateContext(): TemplateContext {
  return {
    monitor: "Monitor de ejemplo",
    monitorId: "000000000000000000000000",
    monitorType: "http",
    url: "https://ejemplo.azkin.io",
    status: "DOWN",
    previousStatus: "UP",
    datetime: new Date().toISOString(),
    httpCode: "200",
    ping: "42",
    detail: "Ejemplo de detalle",
  };
}

/** Variables de las plantillas de `CVE_CRITICAL` (spec 11 §5.4). */
export interface CveTemplateContext {
  [key: string]: string;
  cveId: string;
  score: string;
  severity: string;
  vector: string;
  product: string;
  version: string;
  monitors: string;
  monitorCount: string;
  description: string;
  nvdUrl: string;
  kev: string;
  epss: string;
  openCtiScore: string;
  backportPossible: string;
  escalation: string;
  datetime: string;
}

const uniqueJoin = (values: string[]) => [...new Set(values.filter((v) => v.length > 0))].join(", ");

export function cveTemplateContext(event: CveNotificationEvent, now: Date = new Date()): CveTemplateContext {
  const { cve } = event;
  return {
    cveId: cve.cveId,
    score: cve.score.toFixed(1),
    severity: cve.severity,
    vector: cve.vector || "N/D",
    product: uniqueJoin(cve.affected.map((a) => a.name)),
    version: uniqueJoin(cve.affected.map((a) => a.version ?? "")) || "N/D",
    monitors: event.monitors.map((m) => m.name).join(", "),
    monitorCount: String(event.monitors.length),
    description: cve.description || "Sin descripción",
    nvdUrl: cve.nvdUrl,
    kev: cve.kev ? "Sí (explotación activa conocida, catálogo KEV de CISA)" : "No",
    epss: cve.epssScore === null ? "N/D" : `${(cve.epssScore * 100).toFixed(1)} %`,
    openCtiScore: cve.openCtiScore === null ? "N/D" : cve.openCtiScore.toFixed(1),
    backportPossible: cve.backportPossible
      ? "Posible: la distro del servidor puede haber parchado esta versión sin cambiar su número"
      : "No",
    escalation:
      cve.escalation === "kev"
        ? "Escalamiento: el CVE entró al catálogo KEV de CISA"
        : cve.escalation === "score"
          ? "Escalamiento: la puntuación subió por encima del umbral"
          : "Alerta nueva",
    datetime: now.toISOString(),
  };
}

export function sampleCveTemplateContext(): CveTemplateContext {
  return cveTemplateContext({
    notificationId: "000000000000000000000000",
    eventType: "CVE_CRITICAL",
    cve: {
      cveId: "CVE-2024-12345",
      score: 9.8,
      severity: "CRITICAL",
      vector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H",
      description: "Ejemplo de descripción del CVE",
      affected: [{ name: "nginx", version: "1.18.0" }],
      kev: false,
      epssScore: 0.42,
      openCtiScore: null,
      backportPossible: false,
      nvdUrl: "https://nvd.nist.gov/vuln/detail/CVE-2024-12345",
      escalation: null,
    },
    monitors: [{ id: "000000000000000000000000", name: "Monitor de ejemplo", target: "https://ejemplo.azkin.io" }],
    findingIds: [],
  });
}
