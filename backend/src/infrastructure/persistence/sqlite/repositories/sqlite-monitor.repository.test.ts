// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { openTestDb } from "../../../../test-support/sqlite-test-db";
import { FieldCipher } from "../../../security/field-cipher";
import { StoredSecrets } from "../../stored-secrets";
import { SqliteDb } from "../sqlite-db";
import { SqliteMonitorRepository } from "./sqlite-monitor.repository";
import { CreateMonitorData } from "../../../../application/ports/repositories/monitor-repository";

const ADMIN = "507f1f77bcf86cd799439011";
const CHANNEL_A = "507f1f77bcf86cd7994390aa";
const CHANNEL_B = "507f1f77bcf86cd7994390bb";
const FED = "507f1f77bcf86cd7994390cc";

function httpMonitor(overrides: Partial<CreateMonitorData> = {}): CreateMonitorData {
  return {
    userId: ADMIN,
    name: "  Web  ",
    type: "http",
    target: " https://example.com ",
    interval: 60,
    retries: 1,
    retryInterval: 30,
    group: " Core ",
    tags: ["prod", "web"],
    notificationIds: [CHANNEL_A.toUpperCase()],
    ...overrides,
  };
}

async function withRepo(
  fn: (repo: SqliteMonitorRepository, db: SqliteDb, clock: { now: number }) => Promise<void>,
  secrets?: StoredSecrets,
): Promise<void> {
  const db = openTestDb();
  const clock = { now: Date.UTC(2026, 11, 11, 10, 0, 0) };
  try {
    await fn(new SqliteMonitorRepository(db, secrets, () => clock.now), db, clock);
  } finally {
    db.close();
  }
}

test("monitores: el alta aplica los mismos valores por defecto que el schema Mongo", async () => {
  await withRepo(async (repo) => {
    const m = await repo.create(httpMonitor());
    assert.match(m.id, /^[0-9a-f]{24}$/);
    assert.equal(m.userId, ADMIN);
    assert.equal(m.name, "Web");
    assert.equal(m.target, "https://example.com");
    assert.equal(m.group, "Core");
    assert.deepEqual(m.tags, ["prod", "web"]);
    assert.deepEqual(m.notificationIds, [CHANNEL_A]);
    assert.equal(m.isActive, true);
    assert.equal(m.port, undefined);
    assert.equal(m.portProtocol, "tcp");
    assert.equal(m.keywordMethod, "presence");
    assert.equal(m.dnsRecordType, "A");
    assert.equal(m.snmpVersion, "v2c");
    assert.equal(m.snmpCommunity, "public");
    assert.equal(m.snmpPort, 161);
    assert.equal(m.snmpOid, "1.3.6.1.2.1.1.5.0");
    assert.equal(m.snmpV3AuthProtocol, "md5");
    assert.equal(m.snmpV3PrivProtocol, "des");
    assert.deepEqual(m.headers, {});
    assert.equal(m.userAgent, "");
    assert.equal(m.ignoreTls, false);
    assert.equal(m.sameHostAsAzkin, false);
    assert.equal(m.integrityEnabled, false);
    assert.equal(m.integrityProfile, "static");
    assert.deepEqual(m.integrityVisualMasks, []);
    assert.equal(m.integrityThreshold, 0.1);
    assert.equal(m.importedFromFederatedInstanceId, null);
    assert.equal(m.lastOutageStartedAt, null);
    assert.equal(m.debugMode, false);
    assert.equal(m.debugUntil, null);
    assert.equal(m.debugStartedBy, null);
    assert.equal(m.pushToken, undefined);
    assert.deepEqual(await repo.findById(m.id.toUpperCase()), m);
  });
});

test("monitores: todos los campos opcionales ida y vuelta", async () => {
  await withRepo(async (repo) => {
    const m = await repo.create(httpMonitor({
      type: "snmp", port: 8443, portProtocol: "udp", keyword: "ok", keywordMethod: "absence", dnsResolver: "1.1.1.1",
      dnsRecordType: "MX", snmpVersion: "v3", snmpCommunity: "c", snmpPort: 1161, snmpOid: "1.3", snmpV3Username: "u",
      snmpV3AuthProtocol: "sha", snmpV3AuthKey: "ak", snmpV3PrivProtocol: "aes", snmpV3PrivKey: "pk",
      headers: { Authorization: "Bearer x" }, userAgent: "UA", ignoreTls: true, sameHostAsAzkin: true,
      integrityEnabled: true, integrityProfile: "dynamic", integrityIgnoredCssSelectors: [".ad"],
      integrityVisualMasks: [{ x: 1, y: 2, width: 3, height: 4 }], integrityAllowedScripts: ["https://cdn"],
      integrityThreshold: 0.25, importedFromFederatedInstanceId: FED, pushToken: "tok",
    }));
    const back = await repo.findById(m.id);
    assert.deepEqual(back, m);
    assert.equal(m.portProtocol, "udp");
    assert.equal(m.snmpV3PrivKey, "pk");
    assert.deepEqual(m.headers, { Authorization: "Bearer x" });
    assert.deepEqual(m.integrityVisualMasks, [{ x: 1, y: 2, width: 3, height: 4 }]);
    assert.equal(m.integrityThreshold, 0.25);
    assert.equal(m.importedFromFederatedInstanceId, FED);
  });
});

test("monitores: la edición parcial solo toca lo indicado y actualiza updatedAt", async () => {
  await withRepo(async (repo, _db, clock) => {
    const m = await repo.create(httpMonitor({ headers: { "X-Key": "1" }, keyword: "hola" }));
    clock.now += 1000;
    const outage = new Date(clock.now - 500);
    const updated = await repo.update(m.id, {
      name: " Nuevo ", group: null, tags: [], notificationIds: [CHANNEL_B], isActive: false,
      ongoingOutageStartedAt: outage, debugMode: true, debugUntil: null, debugStartedBy: "admin@x",
    });
    assert.ok(updated);
    assert.equal(updated.name, "Nuevo");
    assert.equal(updated.group, null);
    assert.deepEqual(updated.tags, []);
    assert.deepEqual(updated.notificationIds, [CHANNEL_B]);
    assert.equal(updated.isActive, false);
    assert.equal(updated.ongoingOutageStartedAt?.getTime(), outage.getTime());
    assert.equal(updated.debugMode, true);
    assert.equal(updated.debugStartedBy, "admin@x");
    // Lo no indicado queda igual.
    assert.equal(updated.target, "https://example.com");
    assert.equal(updated.keyword, "hola");
    assert.deepEqual(updated.headers, { "X-Key": "1" });
    assert.equal(updated.updatedAt.getTime(), clock.now);
    assert.equal(updated.createdAt.getTime(), clock.now - 1000);

    assert.equal((await repo.update(m.id, { ongoingOutageStartedAt: null }))?.ongoingOutageStartedAt, null);
    assert.equal(await repo.update("basura", { name: "x" }), null);
    assert.equal(await repo.update("507f1f77bcf86cd799439099", { name: "x" }), null);
  });
});

test("monitores: consultas por estado, push token, debug y etiquetas distintas", async () => {
  await withRepo(async (repo) => {
    const a = await repo.create(httpMonitor({ tags: ["prod", "web"] }));
    const b = await repo.create(httpMonitor({ type: "push", target: "", pushToken: "secret", tags: ["prod", "api"] }));
    const c = await repo.create(httpMonitor({ tags: [] }));
    await repo.update(c.id, { isActive: false });
    await repo.update(a.id, { debugMode: true });

    assert.deepEqual((await repo.findAll()).map((m) => m.id), [a.id, b.id, c.id]);
    assert.deepEqual((await repo.findAllActive()).map((m) => m.id), [a.id, b.id]);
    assert.deepEqual((await repo.findInDebug()).map((m) => m.id), [a.id]);
    assert.equal((await repo.findByPushToken("secret"))?.id, b.id);
    assert.equal(await repo.findByPushToken(""), null);
    assert.equal(await repo.findByPushToken("otro"), null);
    assert.deepEqual(await repo.distinctTags(), ["api", "prod", "web"]);
  });
});

test("monitores: borrar uno, varios (ignorando ids inválidos) y todos", async () => {
  await withRepo(async (repo) => {
    const [a, b, c, d] = await Promise.all([1, 2, 3, 4].map(() => repo.create(httpMonitor())));
    assert.equal(await repo.delete(a.id), true);
    assert.equal(await repo.delete(a.id), false);
    assert.equal(await repo.delete("basura"), false);
    assert.equal(await repo.deleteMany([b.id.toUpperCase(), c.id, "basura", a.id]), 2);
    assert.equal(await repo.deleteMany(["basura"]), 0);
    assert.equal(await repo.deleteAll(), 1);
    assert.equal((await repo.findById(d.id)), null);
  });
});

test("monitores: ids inválidos en el alta se rechazan", async () => {
  await withRepo(async (repo) => {
    await assert.rejects(repo.create(httpMonitor({ userId: "x" })), /userId no es un ID válido/);
    await assert.rejects(repo.create(httpMonitor({ notificationIds: ["x"] })), /notificationId no es un ID válido/);
  });
});

test("monitores: credenciales SNMP y cabeceras se guardan cifradas", async () => {
  const secrets = new StoredSecrets(new FieldCipher("b".repeat(64)));
  await withRepo(async (repo, db) => {
    const m = await repo.create(httpMonitor({ snmpCommunity: "comunidad", snmpV3AuthKey: "auth", headers: { Authorization: "Bearer t" } }));
    const raw = db.get<{ snmp_community: string; snmp_v3_auth_key: string; snmp_v3_priv_key: string; headers: string }>(
      "SELECT snmp_community, snmp_v3_auth_key, snmp_v3_priv_key, headers FROM monitors WHERE id = ?", [m.id],
    )!;
    assert.notEqual(raw.snmp_community, "comunidad");
    assert.notEqual(raw.snmp_v3_auth_key, "auth");
    assert.equal(raw.snmp_v3_priv_key, "");
    assert.ok(!raw.headers.includes("Bearer t"));
    assert.equal(m.snmpCommunity, "comunidad");
    assert.equal(m.snmpV3AuthKey, "auth");
    assert.deepEqual(m.headers, { Authorization: "Bearer t" });

    const updated = await repo.update(m.id, { snmpV3PrivKey: "priv" });
    assert.equal(updated?.snmpV3PrivKey, "priv");
    assert.equal(updated?.snmpCommunity, "comunidad");
  }, secrets);
});

test("monitores: fechas serializadas como string ISO (importación de respaldo) se guardan sin fallar", async () => {
  await withRepo(async (repo) => {
    const iso = "2026-12-01T15:30:00.000Z";
    const m = await repo.create({
      ...httpMonitor(),
      lastOutageStartedAt: iso,
      ongoingOutageStartedAt: null,
      outageRecoveryUpSince: "",
    } as unknown as Parameters<typeof repo.create>[0]);
    assert.equal(m.lastOutageStartedAt?.toISOString(), iso);
    assert.equal(m.ongoingOutageStartedAt, null);
    assert.equal(m.outageRecoveryUpSince, null);

    const updatedIso = "2026-12-02T08:00:00.000Z";
    const updated = await repo.update(m.id, { ongoingOutageStartedAt: updatedIso as unknown as Date });
    assert.equal(updated?.ongoingOutageStartedAt?.toISOString(), updatedIso);
  });
});

test("monitores: persiste y actualiza skipCveAnalysis correctamente", async () => {
  await withRepo(async (repo) => {
    const m = await repo.create({
      ...httpMonitor(),
      name: "Sitio Externo",
      target: "https://external.example",
      skipCveAnalysis: true,
    });
    assert.equal(m.skipCveAnalysis, true);

    const toggled = await repo.update(m.id, { skipCveAnalysis: false });
    assert.equal(toggled?.skipCveAnalysis, false);
  });
});
