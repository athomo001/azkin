// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { AlertEventType } from "../../domain/value-objects/alert-event-type";
import { INotificationTemplate } from "../../domain/entities/notification";

const TITLES: Record<AlertEventType, string> = {
  DOWN: "ALERTA DE CAÍDA (DOWN)",
  RECOVERED: "ALERTA RESTABLECIDA (UP)",
  DEGRADED: "ALERTA DE DEGRADACIÓN (RESPUESTA LENTA/ANÓMALA)",
  LATENCY_HIGH: "ALERTA DE LATENCIA ALTA",
  DEFACEMENT: "ALERTA DE DEFACEMENT",
  CVE_CRITICAL: "ALERTA DE CVE CRÍTICO: {{cveId}} ({{score}})",
};

const CVE_BODY =
  "🛡️ *{{cveId}}* — CVSS {{score}} ({{severity}})\n\n*Software:* {{product}} {{version}}\n*Monitores ({{monitorCount}}):* {{monitors}}\n*En KEV:* {{kev}}\n*EPSS:* {{epss}}\n*Backport:* {{backportPossible}}\n*Vector:* {{vector}}\n\n{{description}}\n\n{{escalation}}. Este aviso dice que hay un CVE crítico para la versión del inventario; no confirma que el sitio sea vulnerable.\n{{nvdUrl}}";

const CVE_WEBHOOK_BODY = JSON.stringify({
  event: "vulnerability.cve_critical",
  cve: { id: "{{cveId}}", score: "{{score}}", severity: "{{severity}}", vector: "{{vector}}", kev: "{{kev}}", epss: "{{epss}}", url: "{{nvdUrl}}" },
  software: { product: "{{product}}", version: "{{version}}", backportPossible: "{{backportPossible}}" },
  monitors: "{{monitors}}",
  escalation: "{{escalation}}",
  datetime: "{{datetime}}",
});

const DEFAULT_BODY =
  "🚨 *{{status}}* 🚨\n\n*Monitor:* {{monitor}}\n*Objetivo:* {{url}}\n*Estado:* {{previousStatus}} ➡️ {{status}}\n*Detalle:* {{detail}}\n*Ping:* {{ping}} ms\n*Fecha/Hora:* {{datetime}}";

const DEFAULT_WEBHOOK_BODY = JSON.stringify({
  event: "monitor.status_changed",
  monitor: { id: "{{monitorId}}", name: "{{monitor}}", type: "{{monitorType}}", target: "{{url}}" },
  transition: { from: "{{previousStatus}}", to: "{{status}}" },
  heartbeat: { timestamp: "{{datetime}}", ping: "{{ping}}", msg: "{{detail}}" },
});

export function defaultTemplateFor(eventType: AlertEventType, channelType: string): INotificationTemplate {
  if (eventType === "CVE_CRITICAL") {
    return channelType === "webhook" ? { body: CVE_WEBHOOK_BODY } : { subject: TITLES[eventType], body: CVE_BODY };
  }
  if (channelType === "webhook") {
    return { body: DEFAULT_WEBHOOK_BODY };
  }
  return { subject: TITLES[eventType], body: DEFAULT_BODY };
}
