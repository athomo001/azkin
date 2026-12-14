// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { z } from "zod";
import { isValidTimeZone } from "../../../application/services/report-schedule";

const scopeItemSchema = z
  .object({
    type: z.enum(["all", "group", "monitor"]),
    value: z.string().min(1).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.type !== "all" && (!data.value || data.value.trim().length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `El alcance de tipo "${data.type}" requiere un valor (id de monitor o nombre de grupo)`,
        path: ["value"],
      });
    }
  });

const scopeSchema = z.array(scopeItemSchema).min(1, "Debe indicarse al menos un alcance").max(1_000);

const baseFields = {
  name: z.string().min(1).max(255),
  enabled: z.boolean(),
  frequency: z.enum(["daily", "weekly", "monthly", "interval"]),
  scope: scopeSchema,
  hour: z.number().int().min(0).max(23),
  minute: z.number().int().min(0).max(59),
  dayOfWeek: z.number().int().min(0).max(6).optional(),
  dayOfMonth: z.number().int().min(1).max(31).optional(),
  intervalDays: z.number().int().min(1).max(365).optional(),
  startDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha de inicio debe tener formato YYYY-MM-DD")
    .optional(),
  // Opcional por compatibilidad con clientes de la API que no envían la zona horaria: si se omite, el
  // controller usa la zona por defecto de la instancia (AZKIN_TIMEZONE).
  timezone: z
    .string()
    .refine(isValidTimeZone, "Zona horaria inválida: usa un identificador IANA, ej. America/Lima")
    .optional(),
  recipientMode: z.enum(["default_alert_email", "custom_list"]),
  recipientEmails: z.array(z.string().email()).max(100),
  includeVulnerabilities: z.boolean().optional(),
  vulnerabilityMinScore: z.number().min(0.1).max(10).optional(),
};

type Frequency = "daily" | "weekly" | "monthly" | "interval";

function validateFrequencyFields<
  T extends { frequency?: Frequency; dayOfWeek?: number; dayOfMonth?: number; intervalDays?: number },
>(data: T, ctx: z.RefinementCtx): void {
  if (data.frequency === "weekly" && data.dayOfWeek === undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Los informes semanales requieren indicar el día de la semana",
      path: ["dayOfWeek"],
    });
  }
  if (data.frequency === "monthly" && data.dayOfMonth === undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Los informes mensuales requieren indicar el día del mes",
      path: ["dayOfMonth"],
    });
  }
  if (data.frequency === "interval" && data.intervalDays === undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Los informes "cada X días" requieren indicar cada cuántos días',
      path: ["intervalDays"],
    });
  }
}

function validateCustomListRecipients<T extends { recipientMode?: "default_alert_email" | "custom_list"; recipientEmails?: string[] }>(
  data: T,
  ctx: z.RefinementCtx,
): void {
  if (data.recipientMode === "custom_list" && (!data.recipientEmails || data.recipientEmails.length === 0)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'El modo "Lista personalizada" requiere al menos un correo destinatario',
      path: ["recipientEmails"],
    });
  }
}

export const createReportDefinitionSchema = z
  .object({
    ...baseFields,
    minute: baseFields.minute.default(0),
    recipientEmails: baseFields.recipientEmails.default([]),
    includeVulnerabilities: baseFields.includeVulnerabilities.default(false),
    vulnerabilityMinScore: baseFields.vulnerabilityMinScore.default(6),
  })
  .superRefine((data, ctx) => {
    validateFrequencyFields(data, ctx);
    validateCustomListRecipients(data, ctx);
  });

export const updateReportDefinitionSchema = z
  .object({
    name: baseFields.name.optional(),
    enabled: baseFields.enabled.optional(),
    frequency: baseFields.frequency.optional(),
    scope: baseFields.scope.optional(),
    hour: baseFields.hour.optional(),
    minute: baseFields.minute.optional(),
    dayOfWeek: baseFields.dayOfWeek,
    dayOfMonth: baseFields.dayOfMonth,
    intervalDays: baseFields.intervalDays,
    startDate: baseFields.startDate,
    timezone: baseFields.timezone,
    recipientMode: baseFields.recipientMode.optional(),
    recipientEmails: baseFields.recipientEmails.optional(),
    includeVulnerabilities: baseFields.includeVulnerabilities,
    vulnerabilityMinScore: baseFields.vulnerabilityMinScore,
  })
  .superRefine((data, ctx) => {
    // Si se cambia la frecuencia, se exige su campo dependiente en el mismo request (igual que
    // antes con weekly/dayOfWeek). Además el caso de uso valida la programación combinada.
    if (data.frequency) validateFrequencyFields(data, ctx);
    if (data.recipientMode === "custom_list") validateCustomListRecipients(data, ctx);
  });
