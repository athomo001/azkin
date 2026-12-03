// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
export const MONITOR_TYPES = ["http", "ping", "port", "dns", "push", "snmp"] as const;

export type MonitorType = (typeof MONITOR_TYPES)[number];

export function isMonitorType(value: unknown): value is MonitorType {
  return typeof value === "string" && (MONITOR_TYPES as readonly string[]).includes(value);
}
