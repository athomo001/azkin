// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { IMonitor } from "../../../domain/entities/monitor";
import { DetectedComponent } from "../../../domain/entities/monitor-component";
import { ComponentFingerprintResult, IComponentFingerprinter } from "../../ports/services/component-fingerprinter";
import { fingerprintPhaseMs } from "../../services/fingerprint-schedule";
import { PLAINTEXT_SECRETS } from "../../../infrastructure/persistence/stored-secrets";
import { SqliteDb } from "../../../infrastructure/persistence/sqlite/sqlite-db";
import { SqliteCveFindingRepository } from "../../../infrastructure/persistence/sqlite/repositories/sqlite-cve-finding.repository";
import { SqliteMonitorComponentRepository } from "../../../infrastructure/persistence/sqlite/repositories/sqlite-monitor-component.repository";
import { SqliteMonitorFingerprintRepository } from "../../../infrastructure/persistence/sqlite/repositories/sqlite-monitor-fingerprint.repository";
import { SqliteMonitorRepository } from "../../../infrastructure/persistence/sqlite/repositories/sqlite-monitor.repository";
import { SqliteVulnerabilitySettingsRepository } from "../../../infrastructure/persistence/sqlite/repositories/sqlite-vulnerability.repositories";
import { openTestDb } from "../../../test-support/sqlite-test-db";
import { FINGERPRINT_MAX_PER_TICK, GONE_RESOLUTION_REASON, RunFingerprintsUseCase } from "./run-fingerprints.usecase";

const ADMIN = "507f1f77bcf86cd799439011";
const HOUR = 60 * 60 * 1000;
const T0 = new Date("2026-12-12T00:00:00Z");

function nginx(version: string): DetectedComponent {
  return {
    ruleId: "nginx",
    detectionKey: "f5:nginx",
    kind: "application",
    name: "nginx",
    vendor: "f5",
    product: "nginx",
    version,
    versionConfidence: "exact",
    cpe: `cpe:2.3:a:f5:nginx:${version}:*:*:*:*:*:*:*`,
    source: "http_header",
    evidence: [{ source: "http_header", text: `server: nginx/${version}` }],
    osContext: null,
    matchOs: false,
    cpeLookup: null,
  };
}

class FakeFingerprinter implements IComponentFingerprinter {
  calls: string[] = [];
  inFlight = 0;
  maxInFlight = 0;
  constructor(public respond: (monitor: IMonitor) => ComponentFingerprintResult | Error) {}

  async fingerprint(monitor: IMonitor): Promise<ComponentFingerprintResult> {
    this.calls.push(monitor.id);
    this.inFlight++;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    await new Promise((resolve) => setTimeout(resolve, 5));
    this.inFlight--;
    const answer = this.respond(monitor);
    if (answer instanceof Error) throw answer;
    return answer;
  }

  describeFailure(err: unknown) {
    return { message: (err as Error).message, requestsMade: 4 };
  }
}

interface Setup {
  db: SqliteDb;
  useCase: RunFingerprintsUseCase;
  fake: FakeFingerprinter;
  fingerprints: SqliteMonitorFingerprintRepository;
  components: SqliteMonitorComponentRepository;
  findings: SqliteCveFindingRepository;
  settings: SqliteVulnerabilitySettingsRepository;
}

function setup(): Setup {
  const db = openTestDb();
  db.run(
    "INSERT INTO users (id, email, username, password_hash, role, created_at, updated_at) VALUES (?, 'admin@azkin.test', 'admin', 'h', 'admin', 0, 0)",
    [ADMIN],
  );
  const fake = new FakeFingerprinter(() => ({ components: [nginx("1.24.0")], osContext: null, requestsMade: 3 }));
  const fingerprints = new SqliteMonitorFingerprintRepository(db);
  const components = new SqliteMonitorComponentRepository(db);
  const findings = new SqliteCveFindingRepository(db);
  const settings = new SqliteVulnerabilitySettingsRepository(db, PLAINTEXT_SECRETS);
  const useCase = new RunFingerprintsUseCase(new SqliteMonitorRepository(db, PLAINTEXT_SECRETS), fingerprints, components, findings, settings, fake);
  return { db, useCase, fake, fingerprints, components, findings, settings };
}

function addMonitor(db: SqliteDb, id: string, type: string, active = 1): void {
  db.run("INSERT INTO monitors (id, user_id, name, type, target, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, 'https://example.test', ?, 0, 0)", [
    id,
    ADMIN,
    `m-${id.slice(-4)}`,
    type,
    active,
  ]);
}

const id = (n: number) => n.toString(16).padStart(24, "0");

test("apagado (`enabled = false`): no da de alta ni detecta nada", async () => {
  const s = setup();
  addMonitor(s.db, id(1), "http");
  assert.deepEqual(await s.useCase.execute(T0), []);
  assert.deepEqual(await s.fingerprints.findAll(), []);
  assert.deepEqual(s.fake.calls, []);
  s.db.close();
});

test("da de alta solo http/snmp activos, cada uno en su desfase, y corre los vencidos", async () => {
  const s = setup();
  addMonitor(s.db, id(1), "http");
  addMonitor(s.db, id(2), "snmp");
  addMonitor(s.db, id(3), "ping");
  addMonitor(s.db, id(4), "http", 0);
  await s.settings.update({ updatedById: ADMIN, enabled: true, fingerprintIntervalHours: 24 });

  assert.deepEqual(await s.useCase.execute(T0), [], "recién dados de alta, todavía no vencen");
  const rows = await s.fingerprints.findAll();
  assert.deepEqual(rows.map((r) => r.monitorId).sort(), [id(1), id(2)]);
  for (const row of rows) assert.equal(row.nextRunAt.getTime() % (24 * HOUR), fingerprintPhaseMs(row.monitorId, 24 * HOUR));

  const later = new Date(T0.getTime() + 24 * HOUR);
  const results = await s.useCase.execute(later);
  assert.equal(results.length, 2);
  assert.ok(results.every((r) => r.success && r.inserted === 1));
  assert.equal((await s.components.findByMonitor(id(1)))[0].status, "auto");
  const state = await s.fingerprints.get(id(1));
  assert.equal(state?.requestsMade, 3);
  assert.equal(state?.lastError, null);
  assert.ok(state!.nextRunAt.getTime() > later.getTime());
  assert.deepEqual(await s.useCase.execute(later), [], "ya reprogramados");
  s.db.close();
});

test("como mucho 10 por tick y de a 3 a la vez", async () => {
  const s = setup();
  for (let n = 1; n <= 14; n++) addMonitor(s.db, id(n), "http");
  await s.settings.update({ updatedById: ADMIN, enabled: true });
  await s.useCase.execute(T0);
  await s.fingerprints.setAllNextRunAt(T0);
  assert.equal((await s.useCase.execute(T0)).length, FINGERPRINT_MAX_PER_TICK);
  assert.equal(s.fake.maxInFlight, 3);
  assert.equal((await s.useCase.execute(T0)).length, 4);
  s.db.close();
});

test("un error queda en el monitor con las peticiones hechas, y no frena a los demás", async () => {
  const s = setup();
  addMonitor(s.db, id(1), "http");
  addMonitor(s.db, id(2), "http");
  await s.settings.update({ updatedById: ADMIN, enabled: true });
  s.fake.respond = (m) => (m.id === id(1) ? new Error("La página respondió 503") : { components: [nginx("1.24.0")], osContext: null, requestsMade: 1 });
  await s.useCase.execute(T0);
  await s.fingerprints.setAllNextRunAt(T0);
  const results = await s.useCase.execute(T0);
  assert.deepEqual(results.map((r) => r.success).sort(), [false, true]);
  const failed = await s.fingerprints.get(id(1));
  assert.equal(failed?.lastError, "La página respondió 503");
  assert.equal(failed?.requestsMade, 4);
  s.db.close();
});

test("tres corridas sin verlo: pasa a gone y sus hallazgos abiertos se resuelven", async () => {
  const s = setup();
  addMonitor(s.db, id(1), "http");
  await s.settings.update({ updatedById: ADMIN, enabled: true });
  const monitor = (await new SqliteMonitorRepository(s.db, PLAINTEXT_SECRETS).findById(id(1)))!;
  await s.useCase.runOne(monitor, 20, T0);
  const [component] = await s.components.findByMonitor(id(1));
  const { finding } = await s.findings.upsert({
    monitorId: id(1),
    componentId: component.id,
    cveId: "CVE-2024-0001",
    score: 9.8,
    scoreSource: "nvd_primary",
    cvssVersion: "3.1",
    vector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H",
    description: "Prueba",
    kev: false,
    epssScore: null,
    backportPossible: false,
    source: "nvd",
    publishedAt: T0,
    lastModifiedAt: T0,
  });

  s.fake.respond = () => ({ components: [], osContext: null, requestsMade: 1 });
  for (let run = 1; run <= 3; run++) await s.useCase.runOne(monitor, 20, new Date(T0.getTime() + run * HOUR));
  const after = await s.components.findById(component.id);
  assert.equal(after?.status, "gone");
  const resolved = await s.findings.findById(finding.id);
  assert.equal(resolved?.status, "resolved");
  assert.equal(resolved?.statusReason, GONE_RESOLUTION_REASON);
  s.db.close();
});

test("cambio de intervalo: reprograma a todos dentro del intervalo nuevo", async () => {
  const s = setup();
  addMonitor(s.db, id(1), "http");
  addMonitor(s.db, id(2), "snmp");
  await s.settings.update({ updatedById: ADMIN, enabled: true, fingerprintIntervalHours: 168 });
  await s.useCase.execute(T0);
  assert.equal(await s.useCase.reschedule(1, T0), 2);
  for (const row of await s.fingerprints.findAll()) {
    assert.ok(row.nextRunAt.getTime() > T0.getTime() && row.nextRunAt.getTime() <= T0.getTime() + HOUR);
  }
  s.db.close();
});

test("skipCveAnalysis: omite detección programada y rechaza detección manual", async () => {
  const s = setup();
  addMonitor(s.db, id(1), "http");
  addMonitor(s.db, id(2), "http");
  s.db.run("UPDATE monitors SET skip_cve_analysis = 1 WHERE id = ?", [id(2)]);
  await s.fingerprints.ensure(id(2), T0);
  await s.settings.update({ updatedById: ADMIN, enabled: true, fingerprintIntervalHours: 1 });

  await s.useCase.syncSchedule(HOUR, T0);
  assert.equal(await s.fingerprints.get(id(2)), null, "debe podar programación previa del monitor omitido");
  assert.ok(await s.fingerprints.get(id(1)));

  const skipped = (await new SqliteMonitorRepository(s.db, PLAINTEXT_SECRETS).findById(id(2)))!;
  const manual = await s.useCase.runOne(skipped, 20, T0);
  assert.equal(manual.success, false);
  assert.match(manual.error ?? "", /omitido/);
  assert.deepEqual(s.fake.calls, []);
  s.db.close();
});

test("detección forzada: informa el avance, no admite otra a la vez y al terminar llama al cruce", async () => {
  const s = setup();
  for (let n = 1; n <= 4; n++) addMonitor(s.db, id(n), "http");
  await s.settings.update({ updatedById: ADMIN, enabled: true });
  await s.useCase.execute(T0);
  const monitors = await new SqliteMonitorRepository(s.db, PLAINTEXT_SECRETS).findAllActive();
  let progressAtDone: unknown = "sin llamar";
  let resolveDone!: () => void;
  const done = new Promise<void>((resolve) => (resolveDone = resolve));

  assert.equal(
    s.useCase.startAll(monitors, 20, async () => {
      progressAtDone = s.useCase.manualProgress();
      resolveDone();
    }),
    true,
  );
  assert.deepEqual({ ...s.useCase.manualProgress(), startedAt: undefined }, { total: 4, done: 0, startedAt: undefined });
  assert.equal(s.useCase.startAll(monitors, 20, async () => undefined), false, "ya hay una en curso");

  await done;
  assert.equal(progressAtDone, null, "el avance se limpia antes de cruzar");
  assert.equal(s.useCase.manualProgress(), null);
  assert.equal(s.fake.maxInFlight <= 3, true);
  assert.equal((await s.fingerprints.get(id(1)))?.lastRunAt !== null, true);
  s.db.close();
});

test("inventoryChanged: software nuevo o con otra versión sí; la misma versión otra vez no", async () => {
  const s = setup();
  addMonitor(s.db, id(1), "http");
  await s.settings.update({ updatedById: ADMIN, enabled: true });
  await s.useCase.execute(T0);
  const monitor = (await new SqliteMonitorRepository(s.db, PLAINTEXT_SECRETS).findById(id(1)))!;
  const run = async (version: string) => {
    s.fake.respond = () => ({ components: [nginx(version)], osContext: null, requestsMade: 1 });
    return (await s.useCase.runOne(monitor, 20, T0)).inventoryChanged;
  };
  assert.equal(await run("1.24.0"), true, "nuevo");
  assert.equal(await run("1.24.0"), false, "igual");
  assert.equal(await run("1.26.0"), true, "otra versión");
  s.db.close();
});
