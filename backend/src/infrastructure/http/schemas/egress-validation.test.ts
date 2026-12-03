// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { createMonitorSchema, updateMonitorSchema } from "./monitor.schema";
import { createNotificationSchema, updateNotificationSchema } from "./notification.schema";

const baseMonitor = { name: "m", interval: 60 };

test("QA-040: el schema de monitores rechaza la metadata de la nube como objetivo", () => {
  assert.equal(createMonitorSchema.safeParse({ ...baseMonitor, type: "http", target: "http://169.254.169.254/" }).success, false);
  assert.equal(createMonitorSchema.safeParse({ ...baseMonitor, type: "ping", target: "169.254.169.254" }).success, false);
  assert.equal(updateMonitorSchema.safeParse({ target: "http://[::ffff:169.254.169.254]/" }).success, false);
});

test("QA-040: el schema de monitores sigue aceptando objetivos de la LAN", () => {
  assert.equal(createMonitorSchema.safeParse({ ...baseMonitor, type: "http", target: "http://192.168.1.10:8006/" }).success, true);
  assert.equal(createMonitorSchema.safeParse({ ...baseMonitor, type: "ping", target: "10.0.0.1" }).success, true);
});

test("QA-040: webhookUrl debe ser http(s) y no un destino bloqueado", () => {
  const webhook = (webhookUrl: string) => ({ name: "w", type: "webhook" as const, config: { webhookUrl } });
  assert.equal(createNotificationSchema.safeParse(webhook("https://hooks.example.com/x")).success, true);
  assert.equal(createNotificationSchema.safeParse(webhook("http://192.168.1.20:5678/webhook")).success, true);
  assert.equal(createNotificationSchema.safeParse(webhook("file:///etc/passwd")).success, false);
  assert.equal(createNotificationSchema.safeParse(webhook("http://169.254.169.254/")).success, false);
  assert.equal(createNotificationSchema.safeParse(webhook("no es una url")).success, false);
});

test("QA-040: al editar, un webhookUrl enmascarado (sin cambios) se acepta", () => {
  assert.equal(updateNotificationSchema.safeParse({ config: { webhookUrl: "••••abcd" } }).success, true);
});
