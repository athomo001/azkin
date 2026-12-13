// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { z } from "zod";
import { ALERT_EVENT_TYPES } from "../../../domain/value-objects/alert-event-type";
import { renderTemplate, sampleTemplateContext, sampleCveTemplateContext } from "../../notifier/template-renderer";
import { alwaysBlockedTargetReason, describeBlockedEgress } from "../../../application/services/egress-policy";
import { SECRET_MASK_PREFIX } from "../../../application/services/notification-secrets";

/**
 * El webhook debe ser una URL http(s) y no apuntar a un destino bloqueado siempre. Un valor
 * enmascarado (`••••abcd`) significa "sin cambios" al editar y se deja pasar.
 */
function validateWebhookUrl(config: Record<string, unknown> | undefined, ctx: z.RefinementCtx): void {
  const url = config?.webhookUrl;
  if (url === undefined || url === null || url === "") return;
  if (typeof url !== "string") {
    ctx.addIssue({ code: "custom", message: "webhookUrl debe ser texto", path: ["config", "webhookUrl"] });
    return;
  }
  if (url.startsWith(SECRET_MASK_PREFIX)) return;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    ctx.addIssue({ code: "custom", message: "webhookUrl no es una URL válida", path: ["config", "webhookUrl"] });
    return;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    ctx.addIssue({ code: "custom", message: "webhookUrl debe usar http:// o https://", path: ["config", "webhookUrl"] });
    return;
  }
  const blocked = alwaysBlockedTargetReason(url);
  if (blocked) {
    ctx.addIssue({ code: "custom", message: describeBlockedEgress(parsed.host, blocked), path: ["config", "webhookUrl"] });
  }
}

const templateSchema = z.object({
  subject: z.string().max(255).optional(),
  body: z.string().min(1).max(10_000),
});

const eventsSchema = z.union([z.literal("all"), z.array(z.enum(ALERT_EVENT_TYPES)).min(1).max(20)]);

const templatesSchema = z.partialRecord(z.enum(ALERT_EVENT_TYPES), templateSchema);

/**
 * Valida el formato mínimo por canal (JSON válido para webhook, asunto+cuerpo para email)
 * renderizando cada plantilla contra un contexto de ejemplo antes de guardar.
 */
function validateTemplatesForType(
  type: string,
  templates: Record<string, { subject?: string; body: string }> | undefined,
  ctx: z.RefinementCtx,
): void {
  if (!templates) return;
  const sample = sampleTemplateContext();
  const cveSample = sampleCveTemplateContext();

  for (const [eventType, template] of Object.entries(templates)) {
    const rendered = renderTemplate(template.body, eventType === "CVE_CRITICAL" ? cveSample : sample);

    if (type === "webhook") {
      try {
        JSON.parse(rendered);
      } catch {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `La plantilla de webhook para el evento ${eventType} no produce un JSON válido`,
          path: ["templates", eventType, "body"],
        });
      }
    }

    if (type === "email") {
      if (!template.subject || template.subject.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `La plantilla de email para el evento ${eventType} requiere un asunto`,
          path: ["templates", eventType, "subject"],
        });
      }
      if (!template.body || template.body.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `La plantilla de email para el evento ${eventType} requiere un cuerpo`,
          path: ["templates", eventType, "body"],
        });
      }
    }
  }
}

export const createNotificationSchema = z
  .object({
    name: z.string().min(1).max(255),
    type: z.enum(["email", "slack", "telegram", "discord", "webhook"]),
    config: z.record(z.string(), z.any()),
    isActive: z.boolean().optional(),
    events: eventsSchema.optional(),
    templates: templatesSchema.optional(),
  })
  .superRefine((data, ctx) => {
    validateTemplatesForType(data.type, data.templates, ctx);
    validateWebhookUrl(data.config, ctx);
  });

export const updateNotificationSchema = z
  .object({
    name: z.string().min(1).max(255).optional(),
    config: z.record(z.string(), z.any()).optional(),
    isActive: z.boolean().optional(),
    events: eventsSchema.optional(),
    templates: templatesSchema.optional(),
    // El tipo de canal es inmutable tras la creación; se requiere para validar plantillas al editar.
    type: z.enum(["email", "slack", "telegram", "discord", "webhook"]).optional(),
  })
  .superRefine((data, ctx) => {
    validateTemplatesForType(data.type ?? "", data.templates, ctx);
    validateWebhookUrl(data.config, ctx);
  });
