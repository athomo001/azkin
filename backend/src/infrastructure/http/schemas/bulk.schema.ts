// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
/** Schemas de las rutas de operaciones masivas, respaldos, debug y federación entre pares (QA-049). */
import { z } from "zod";
import { MAX_BULK_ITEMS, objectIdListSchema, objectIdSchema, presentedPasswordSchema } from "./common.schema";
import { DEBUG_DURATIONS } from "../../../application/services/debug-mode";

const anyObject = z.record(z.string(), z.unknown());
const debugDuration = z.enum(Object.keys(DEBUG_DURATIONS) as [keyof typeof DEBUG_DURATIONS, ...(keyof typeof DEBUG_DURATIONS)[]]);
const isoDate = z.string().max(64).nullish();

// --- Monitores ---
export const bulkDeleteMonitorsSchema = z.object({ ids: objectIdListSchema });

export const bulkImportCsvSchema = z.object({ csv: z.string().trim().min(1, "Se requiere el campo 'csv' con el contenido del archivo") });

export const importAssetsSchema = z.object({ monitors: z.array(anyObject).min(1).max(MAX_BULK_ITEMS * 5) });

export const bulkAssignNotificationSchema = z.object({
  monitorIds: objectIdListSchema,
  notificationId: objectIdSchema,
  action: z.enum(["add", "remove"]),
});

// --- Respaldos ---
const backupPassphrase = z.string().max(1024).optional();

export const createBackupSchema = z.object({
  strategy: z.enum(["accumulate", "replace"]).optional(),
  passphrase: backupPassphrase,
});

export const downloadBackupSchema = z.object({ passphrase: backupPassphrase }).default({});

const backupSection = z.array(anyObject).max(MAX_BULK_ITEMS * 10).optional();
export const importBackupSchema = z.union([
  z.object({ file: anyObject.refine((f) => f.format === "azkin-backup-encrypted"), passphrase: z.string().max(1024).optional() }),
  z.looseObject({ monitors: backupSection, notifications: backupSection, admins: backupSection, viewers: backupSection }),
]);

export const purgeInstanceSchema = z.object({ currentPassword: presentedPasswordSchema.optional() });

// --- Debug ---
export const setMonitorDebugSchema = z.object({
  enabled: z.boolean(),
  duration: debugDuration.optional(),
  deleteTraces: z.boolean().optional(),
});

export const bulkSetDebugSchema = z.object({
  enabled: z.boolean(),
  duration: debugDuration.optional(),
  monitorIds: objectIdListSchema.optional(),
  group: z.string().max(200).optional(),
});

export const exportDebugSchema = z.object({
  format: z.enum(["json", "ndjson", "csv"]).optional(),
  includeBody: z.boolean().optional(),
  monitorIds: z.union([z.literal("all"), objectIdListSchema]),
  from: isoDate,
  to: isoDate,
});

export const applyRecommendationsSchema = z.object({ keys: z.array(z.string().max(100)).min(1).max(50) });

// --- Sistema ---
export const sendTestEmailSchema = z.object({ recipient: z.email().max(320) });

export const setAppSmtpChannelSchema = z.object({ notificationChannelId: objectIdSchema.nullable().optional() });

// --- Federación entre pares (lo que manda otra instancia) ---
export const peerRegisterLinkSchema = z.object({
  localMonitorId: z.string().min(1).max(64),
  remoteMonitorId: z.string().min(1).max(64),
  remoteMonitorName: z.string().max(500),
});

export const peerSponsorUnlockedSchema = z.object({
  originInstanceId: z.string().max(256),
  token: z.string().max(8192),
  seenInstanceIds: z.array(z.string().max(256)).max(100).optional(),
});
