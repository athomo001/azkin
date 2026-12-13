// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { ObjectId } from "mongodb";
import { MonitorStatus } from "../domain/value-objects/monitor-status";
import { SqliteDb } from "../infrastructure/persistence/sqlite/sqlite-db";
import { SqliteAuditLogRepository } from "../infrastructure/persistence/sqlite/repositories/sqlite-audit-log.repository";
import { SqliteFederatedHeartbeatRepository } from "../infrastructure/persistence/sqlite/repositories/sqlite-federated-heartbeat.repository";
import { SqliteHeartbeatRepository } from "../infrastructure/persistence/sqlite/repositories/sqlite-heartbeat.repository";
import { SqliteInstanceIdentityRepository } from "../infrastructure/persistence/sqlite/repositories/sqlite-instance-identity.repository";
import { SqliteMonitorRepository } from "../infrastructure/persistence/sqlite/repositories/sqlite-monitor.repository";
import { SqliteNotificationRepository } from "../infrastructure/persistence/sqlite/repositories/sqlite-notification.repository";
import { SqliteUserRepository } from "../infrastructure/persistence/sqlite/repositories/sqlite-user.repository";
import { SINGLETON_IDS } from "../infrastructure/persistence/sqlite/repositories/singleton-ids";
import { FieldCipher } from "../infrastructure/security/field-cipher";
import { encryptPrivateKey } from "../infrastructure/security/tls-key-cipher";
import { StoredSecrets } from "../infrastructure/persistence/stored-secrets";
import { MigrationOptions, MigrationOutcome } from "../scripts/migrate-mongo/migrate";
import { MongoDoc } from "../scripts/migrate-mongo/mongo-source";

/*
 * Base 1.x de ejemplo para los tests de la migración: la usan la fuente en memoria y el test de
 * integración contra un Mongo real, así los dos comprueban lo mismo.
 */
export const KEY = "a".repeat(64);
export const OTHER_KEY = "b".repeat(64);
export const NOW = Date.UTC(2026, 11, 11, 12, 0, 0);
export const MIN = 60_000;
export const DAY = 24 * 60 * MIN;

export const oid = (n: number) => new ObjectId(n.toString(16).padStart(24, "0").replace(/^0/, "6"));
export const ADMIN = oid(1);
export const VIEWER = oid(2);
export const CHANNEL = oid(3);
export const WEB = oid(4);
export const PING = oid(5);
export const DELETED_MONITOR = oid(6);
export const PEER = oid(7);
export const LINK = oid(8);

/** `now` fija el instante de referencia: los tests de contrato lo cambian para grabar contra un 1.6.0 real. */
export function dataset(now: number = NOW): Record<string, MongoDoc[]> {
  const cipher = new FieldCipher(KEY);
  const heartbeats: MongoDoc[] = [];
  // WEB: un beat por hora durante 2 días, con una caída, más uno repetido en el mismo ms.
  for (let h = 48; h >= 1; h--) {
    heartbeats.push({ _id: new ObjectId(), monitorId: WEB, timestamp: new Date(now - h * 60 * MIN), status: h === 5 ? 0 : 1, ping: h === 5 ? null : 20 + h, msg: h === 5 ? "timeout" : "200 - OK" });
  }
  heartbeats.push({ _id: new ObjectId(), monitorId: WEB, timestamp: new Date(now - 60 * MIN), status: 4, ping: 900, msg: "lento" });
  heartbeats.push({ _id: new ObjectId(), monitorId: WEB, timestamp: new Date(now - 40 * DAY), status: 1, ping: 1 }); // vencido
  heartbeats.push({ _id: new ObjectId(), monitorId: WEB, timestamp: new Date(now - 2 * MIN), status: 9 }); // estado inválido
  heartbeats.push({ _id: new ObjectId(), monitorId: PING, timestamp: new Date(now - 3 * MIN), status: 1, ping: 4, debug: true });
  heartbeats.push({ _id: new ObjectId(), monitorId: DELETED_MONITOR, timestamp: new Date(now - MIN), status: 1 }); // huérfano

  return {
    users: [
      { _id: ADMIN, email: " Root@Example.com ", username: "root", passwordHash: "$2b$hash", role: "admin", preferences: { nyanCatMode: true }, tokenVersion: 2, createdAt: new Date(now - 90 * DAY), updatedAt: new Date(now - DAY) },
      { _id: VIEWER, username: "tv", passwordHash: "$2b$tv", role: "viewer", adminId: ADMIN, permissions: [{ _id: new ObjectId(), type: "group", value: "core" }], isTvSessionEnabled: true },
    ],
    apikeys: [{ _id: oid(20), adminId: ADMIN, name: "ci", keyHash: "h", keyPrefix: "azk_", scopes: ["read", "write"], createdAt: new Date(now - DAY) }],
    notifications: [{ _id: CHANNEL, userId: ADMIN, name: "Slack", type: "slack", config: { webhookUrl: cipher.encrypt("https://hooks.example/x") }, events: ["down"], createdAt: new Date(now - DAY) }],
    monitors: [
      { _id: WEB, userId: ADMIN, name: "Web", type: "http", target: "https://example.com", interval: 60, tags: ["prod"], notificationIds: [CHANNEL], headers: { Authorization: cipher.encrypt("Bearer x") }, integrityVisualMasks: [{ _id: new ObjectId(), x: 1, y: 2, width: 3, height: 4 }], createdAt: new Date(now - 60 * DAY) },
      { _id: PING, userId: ADMIN, name: "Router", type: "snmp", target: "10.0.0.1", snmpCommunity: cipher.encrypt("public"), group: "core" },
    ],
    maintenancewindows: [{ _id: oid(30), createdBy: ADMIN, name: "Ventana", scope: [{ _id: new ObjectId(), type: "all" }], mode: "scheduled", startAt: new Date(now), endAt: new Date(now + DAY) }],
    reportdefinitions: [{ _id: oid(31), createdBy: ADMIN, name: "Semanal", frequency: "weekly", scope: [{ type: "all" }], hour: 8, dayOfWeek: 1, recipientMode: "default_alert_email" }],
    federatedinstances: [{ _id: PEER, label: "Par", remoteUrl: "https://peer.example", remoteSecretEncrypted: encryptPrivateKey("secreto", KEY), createdById: ADMIN, status: "enrolled" }],
    federatedmonitorlinks: [{ _id: LINK, localMonitorId: WEB, federatedInstanceId: PEER, remoteMonitorId: "abc", remoteMonitorLabel: "Web remota", createdById: ADMIN }],
    federatedheartbeats: [
      { _id: new ObjectId(), federatedMonitorLinkId: LINK, timestamp: new Date(now - 2 * MIN), status: 1, ping: 30 },
      { _id: new ObjectId(), federatedMonitorLinkId: LINK, timestamp: new Date(now - 2 * MIN), status: 1, ping: 30 }, // reenvío
      { _id: new ObjectId(), federatedMonitorLinkId: LINK, timestamp: new Date(now - MIN), status: 0, ping: null },
      { _id: new ObjectId(), federatedMonitorLinkId: oid(99), timestamp: new Date(now - MIN), status: 1 }, // vínculo borrado
    ],
    federationenrollmenttokens: [
      { _id: oid(40), tokenHash: "vigente", createdById: ADMIN, expiresAt: new Date(now + 10 * MIN) },
      { _id: oid(41), tokenHash: "vencido", createdById: ADMIN, expiresAt: new Date(now - MIN) },
    ],
    authsessions: [
      { _id: oid(50), userId: ADMIN, currentJti: "j1", expiresAt: new Date(now + DAY), lastUsedAt: new Date(now - MIN), ip: "1.2.3.4" },
      { _id: oid(51), userId: ADMIN, currentJti: "j0", expiresAt: new Date(now - DAY) },
    ],
    attempt_throttles: [
      { _id: new ObjectId(), key: "login:root", attempts: 3, expiresAt: new Date(now + 10 * MIN) },
      { _id: new ObjectId(), key: "login:old", attempts: 1, expiresAt: new Date(now - MIN) },
    ],
    auditlogs: [{ _id: oid(60), actorId: ADMIN, action: "monitor.create", targetType: "monitor", targetIds: [WEB, PING], metadata: { monitorId: WEB.toHexString() }, createdAt: new Date(now - DAY) }],
    backups: [{ _id: oid(70), userId: ADMIN, strategy: "replace", payload: { monitors: [] }, createdAt: new Date(now - DAY) }],
    monitor_debug_traces: [
      { _id: new ObjectId(), monitorId: WEB, timestamp: new Date(now - DAY), trigger: "manual", durationMs: 12, context: { a: 1 } },
      { _id: new ObjectId(), monitorId: WEB, timestamp: new Date(now - 20 * DAY), trigger: "scheduled" },
    ],
    heartbeats,
    instanceidentities: [{ _id: new ObjectId(SINGLETON_IDS.instanceIdentity), instanceId: "x".repeat(64), sponsorButtonUnlocked: true, createdAt: new Date(now - 90 * DAY) }],
    monitoringenginesettings: [{ _id: new ObjectId(SINGLETON_IDS.monitoringEngineSettings), degradedLatencyMs: 800, updatedById: ADMIN, updatedAt: new Date(now - DAY) }],
    thememodesettings: [
      { _id: new ObjectId(SINGLETON_IDS.themeModeSettings), disabledModeIds: ["matrix"], updatedById: ADMIN, updatedAt: new Date(now) },
      { _id: new ObjectId(), disabledModeIds: [], updatedById: ADMIN }, // duplicado que la app nunca leyó
    ],
  };
}

export function tempDir(): { dir: string; target: string; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "azkin-migrate-"));
  return { dir, target: path.join(dir, "azkin.db"), cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

export function migrationOptions(target: string, overrides: Partial<MigrationOptions> = {}): MigrationOptions {
  return {
    targetPath: target,
    dryRun: false,
    batchSize: 3, // chico a propósito: varias transacciones por colección
    reportPath: path.join(path.dirname(target), "migration-report.json"),
    encryptionKey: KEY,
    now: NOW,
    random: () => 0,
    ...overrides,
  };
}

/**
 * Comprobaciones de una migración completa del dataset: el informe y la base resultante,
 * leída con los repositorios reales del backend 2.0.
 */
export async function assertCompleteMigration(outcome: MigrationOutcome, dir: string): Promise<void> {
  const target = path.join(dir, "azkin.db");
  const failed = outcome.report?.checks.filter((c) => !c.ok);
  assert.equal(outcome.status, "migrated", outcome.report?.error ?? JSON.stringify(failed, null, 2));
  assert.deepEqual(fs.readdirSync(dir).sort(), ["azkin.db", "migration-report.json"]);

  const report = outcome.report!;
  assert.ok(report.ok);
  assert.equal(report.heartbeatTimestampsShifted, 1);
  assert.deepEqual(report.tables.heartbeats, { source: 53, copied: 50, skipped: { vencidos: 1, "de monitores borrados": 1, "estado inválido": 1 } });
  assert.deepEqual(report.tables.federated_heartbeats, { source: 4, copied: 2, skipped: { vencidos: 0, "de vínculos borrados": 1, repetidos: 1 } });
  assert.deepEqual(report.tables.auth_sessions, { source: 2, copied: 1, skipped: { vencidas: 1 } });
  assert.deepEqual(report.tables.monitor_debug_traces, { source: 2, copied: 1, skipped: { vencidas: 1 } });
  assert.deepEqual(report.tables.theme_mode_settings, { source: 2, copied: 1, skipped: { "sin el ID fijo del singleton": 1 } });
  assert.deepEqual(report.tables.app_smtp_settings, { source: 0, copied: 0, skipped: {} });
  assert.deepEqual(report.checks.map((c) => c.name), [
    "conteos", "heartbeats por monitor", "heartbeats federados por vínculo", "uptime 24 h y último estado",
    "disponibilidad 30 días", "muestra campo a campo", "secretos", "integridad SQLite",
  ]);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "migration-report.json"), "utf8")).tables.heartbeats.copied, 50);

  // La base resultante se lee con los repositorios reales del backend 2.0.
  const db = SqliteDb.open(target);
  try {
    const secrets = new StoredSecrets(new FieldCipher(KEY));
    const users = new SqliteUserRepository(db);
    const root = await users.findByEmail("root@example.com");
    assert.equal(root?.id, ADMIN.toHexString());
    assert.equal(root?.passwordHash, "$2b$hash");
    assert.equal(root?.tokenVersion, 2);
    const viewer = await users.findById(VIEWER.toHexString());
    assert.deepEqual(viewer?.permissions, [{ type: "group", value: "core" }]);

    const monitors = new SqliteMonitorRepository(db, secrets);
    const web = await monitors.findById(WEB.toHexString());
    assert.equal(web?.headers?.Authorization, "Bearer x");
    assert.deepEqual(web?.notificationIds, [CHANNEL.toHexString()]);
    assert.equal(web?.retries, 0, "un campo ausente en Mongo toma el DEFAULT de la columna");
    assert.equal((await monitors.findById(PING.toHexString()))?.snmpCommunity, "public");

    const [channel] = await new SqliteNotificationRepository(db, secrets).findAll();
    assert.equal(channel.config.webhookUrl, "https://hooks.example/x");

    const beats = await new SqliteHeartbeatRepository(db, () => NOW).findLast24h(WEB.toHexString());
    const last = beats.slice(-2);
    assert.deepEqual(last.map((b) => [b.timestamp.getTime() - NOW, b.status]), [[-60 * MIN, MonitorStatus.UP], [-60 * MIN + 1, MonitorStatus.DEGRADED]]);

    const fed = await new SqliteFederatedHeartbeatRepository(db, () => NOW).findHistory(LINK.toHexString());
    assert.equal(fed.length, 2);

    const audit = await new SqliteAuditLogRepository(db).findLastIncidentAlert(WEB.toHexString(), CHANNEL.toHexString());
    assert.equal(audit, null, "la entrada migrada no es una alerta de incidente");
    assert.deepEqual(db.all("SELECT target_id FROM audit_log_targets ORDER BY position").map((r) => (r as { target_id: string }).target_id), [WEB.toHexString(), PING.toHexString()]);

    const identity = await new SqliteInstanceIdentityRepository(db).getOrCreate(() => "no-debe-usarse");
    assert.equal(identity.instanceId, "x".repeat(64));
    assert.equal(identity.sponsorButtonUnlocked, true);

    const meta = db.get<{ completed_at: number; report: string }>("SELECT completed_at, report FROM migration_meta");
    assert.ok(meta && meta.completed_at > 0);
    assert.equal(JSON.parse(meta.report).tables.users.copied, 2);
  } finally {
    db.close();
  }
}
