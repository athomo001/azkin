// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { z } from "zod";
import { HOST_TARGET_TYPES, isHostOrIp } from "../../../application/services/target-validation";
import { alwaysBlockedTargetReason, describeBlockedEgress } from "../../../application/services/egress-policy";
import { objectIdListSchema, objectIdSchema } from "./common.schema";

const isHttpUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

export const createMonitorSchema = z
  .object({
    name: z.string().min(1).max(255),
    type: z.enum(["http", "ping", "port", "dns", "push", "snmp"]),
    target: z.string().min(1).max(512).optional(),
    port: z.number().int().min(1).max(65535).optional(),
    portProtocol: z.enum(["tcp", "udp"]).optional(),
    interval: z.number().int().min(20),
    retries: z.number().int().min(0).default(0),
    retryInterval: z.number().int().min(20).default(60),
    group: z.string().max(100).nullable().optional(),
    tags: z.array(z.string().max(50)).max(10).default([]),
    notificationIds: z.array(z.string().max(64)).max(100).optional(),
    
    // Configuración avanzada / HTTP / Cloudflare
    headers: z.record(z.string(), z.string()).optional(),
    userAgent: z.string().optional(),
    ignoreTls: z.boolean().optional(),
    skipCveAnalysis: z.boolean().optional(),
    sameHostAsAzkin: z.boolean().optional(),
    
    // Opciones específicas
    keyword: z.string().optional(),
    keywordMethod: z.enum(["presence", "absence"]).optional(),
    dnsResolver: z.string().optional(),
    dnsRecordType: z.enum(["A", "AAAA", "CNAME", "MX", "TXT"]).optional(),

    // SNMP Specific
    snmpVersion: z.enum(["v1", "v2c", "v3"]).optional(),
    snmpCommunity: z.string().optional(),
    snmpPort: z.number().int().min(1).max(65535).optional(),
    snmpOid: z.string().optional(),
    snmpV3Username: z.string().optional(),
    snmpV3AuthProtocol: z.enum(["md5", "sha"]).optional(),
    snmpV3AuthKey: z.string().optional(),
    snmpV3PrivProtocol: z.enum(["des", "aes"]).optional(),
    snmpV3PrivKey: z.string().optional(),

    // Detección de Defacement / Integridad
    integrityEnabled: z.boolean().optional(),
    integrityProfile: z.enum(["static", "dynamic"]).optional(),
    integrityIgnoredCssSelectors: z.array(z.string().max(500)).max(200).optional(),
    integrityVisualMasks: z
      .array(
        z.object({
          x: z.number(),
          y: z.number(),
          width: z.number(),
          height: z.number(),
        })
      )
      .optional(),
    integrityAllowedScripts: z.array(z.string().max(2048)).max(200).optional(),
    integrityThreshold: z.number().min(0).max(1).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.type !== "push" && !data.target) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "target is required when type is not 'push'",
        path: ["target"],
      });
    }
    if (data.type === "port" && data.port === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "port is required when type is 'port'",
        path: ["port"],
      });
    }
    if (data.type === "dns" && !data.dnsResolver) {
      // Sin esto, la consulta se resuelve contra el resolver del propio servidor de Azkin y no
      // valida nada del servidor DNS que se quería monitorear — ver dns.checker.ts.
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "dnsResolver is required when type is 'dns'",
        path: ["dnsResolver"],
      });
    }
    if (data.type === "http" && data.target && !isHttpUrl(data.target)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "target must be a valid http(s) URL when type is 'http'",
        path: ["target"],
      });
    }
    addHostTargetIssues(data, ctx);
  });

/**
 * Para ping/puerto/DNS/SNMP, `target` (y el `dnsResolver` del monitor DNS) deben ser una IP
 * o un hostname válido. En una actualización sin `type`, al menos se rechaza un valor que empiece
 * con "-" (nunca es válido para ningún tipo, ni siquiera una URL).
 */
function addHostTargetIssues(
  data: { type?: string; target?: string; dnsResolver?: string },
  ctx: z.RefinementCtx,
): void {
  if (data.target && (data.target.startsWith("-") || (data.type && HOST_TARGET_TYPES.has(data.type) && !isHostOrIp(data.target)))) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "target must be a valid hostname or IP address for this monitor type",
      path: ["target"],
    });
  }
  const blocked = data.target ? alwaysBlockedTargetReason(data.target) : null;
  if (blocked) {
    ctx.addIssue({ code: "custom", message: describeBlockedEgress(data.target!, blocked), path: ["target"] });
  }
  if (data.dnsResolver && !isHostOrIp(data.dnsResolver)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "dnsResolver must be a valid hostname or IP address",
      path: ["dnsResolver"],
    });
  }
}

export const updateMonitorSchema = z
  .object({
    name: z.string().min(1).max(255).optional(),
    type: z.enum(["http", "ping", "port", "dns", "push", "snmp"]).optional(),
    target: z.string().min(1).max(512).optional(),
    port: z.number().int().min(1).max(65535).optional(),
    portProtocol: z.enum(["tcp", "udp"]).optional(),
    interval: z.number().int().min(20).optional(),
    retries: z.number().int().min(0).optional(),
    retryInterval: z.number().int().min(20).optional(),
    group: z.string().max(100).nullable().optional(),
    tags: z.array(z.string().max(50)).max(10).optional(),
    isActive: z.boolean().optional(),
    notificationIds: z.array(z.string().max(64)).max(100).optional(),

    headers: z.record(z.string(), z.string()).optional(),
    userAgent: z.string().optional(),
    ignoreTls: z.boolean().optional(),
    skipCveAnalysis: z.boolean().optional(),
    sameHostAsAzkin: z.boolean().optional(),

    keyword: z.string().optional(),
    keywordMethod: z.enum(["presence", "absence"]).optional(),
    dnsResolver: z.string().optional(),
    dnsRecordType: z.enum(["A", "AAAA", "CNAME", "MX", "TXT"]).optional(),

    // SNMP Specific
    snmpVersion: z.enum(["v1", "v2c", "v3"]).optional(),
    snmpCommunity: z.string().optional(),
    snmpPort: z.number().int().min(1).max(65535).optional(),
    snmpOid: z.string().optional(),
    snmpV3Username: z.string().optional(),
    snmpV3AuthProtocol: z.enum(["md5", "sha"]).optional(),
    snmpV3AuthKey: z.string().optional(),
    snmpV3PrivProtocol: z.enum(["des", "aes"]).optional(),
    snmpV3PrivKey: z.string().optional(),

    integrityEnabled: z.boolean().optional(),
    integrityProfile: z.enum(["static", "dynamic"]).optional(),
    integrityIgnoredCssSelectors: z.array(z.string().max(500)).max(200).optional(),
    integrityVisualMasks: z
      .array(
        z.object({
          x: z.number(),
          y: z.number(),
          width: z.number(),
          height: z.number(),
        })
      )
      .optional(),
    integrityAllowedScripts: z.array(z.string().max(2048)).max(200).optional(),
    integrityThreshold: z.number().min(0).max(1).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "at least one field is required",
  })
  .superRefine((data, ctx) => addHostTargetIssues(data, ctx));

export const bulkUpdateMonitorsSchema = z.object({
  monitorIds: objectIdListSchema,
  patch: z
    .object({
      ignoreTls: z.boolean().optional(),
      skipCveAnalysis: z.boolean().optional(),
      tags: z.array(z.string().max(50)).max(10).optional(),
      notificationIds: z.array(objectIdSchema).max(100).optional(),
      integrityEnabled: z.boolean().optional(),
      integrityProfile: z.enum(["static", "dynamic"]).optional(),
      integrityIgnoredCssSelectors: z.array(z.string().max(500)).max(200).optional(),
      integrityThreshold: z.number().min(0).max(1).optional(),
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: "at least one field is required",
    }),
});
