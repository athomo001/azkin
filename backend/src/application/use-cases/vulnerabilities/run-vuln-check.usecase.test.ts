// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { NewMonitorComponent } from "../../ports/repositories/monitor-component-repository";
import { CveAlert, ICveAlertSender } from "../../ports/services/cve-alert-sender";
import { CveQueryTooBroadError, CveRecord, ICveSource, IKevCatalog, IOpenCtiClient } from "../../ports/services/cve-source";
import { PLAINTEXT_SECRETS } from "../../../infrastructure/persistence/stored-secrets";
import { SqliteDb } from "../../../infrastructure/persistence/sqlite/sqlite-db";
import { SqliteCveFindingRepository } from "../../../infrastructure/persistence/sqlite/repositories/sqlite-cve-finding.repository";
import { SqliteMonitorComponentRepository } from "../../../infrastructure/persistence/sqlite/repositories/sqlite-monitor-component.repository";
import { SqliteMonitorRepository } from "../../../infrastructure/persistence/sqlite/repositories/sqlite-monitor.repository";
import { SqliteVulnerabilitySettingsRepository } from "../../../infrastructure/persistence/sqlite/repositories/sqlite-vulnerability.repositories";
import { openTestDb } from "../../../test-support/sqlite-test-db";
import { NVD_WINDOW_OVERLAP_MS, RunVulnCheckUseCase } from "./run-vuln-check.usecase";

const ADMIN = "507f1f77bcf86cd799439011";
const WEB1 = "aaaaaaaaaaaaaaaaaaaaaaa1";
const WEB2 = "aaaaaaaaaaaaaaaaaaaaaaa2";
const HOUR = 60 * 60 * 1000;
const NOW = new Date("2026-12-12T06:07:00Z");

function cve(id: string, overrides: Partial<CveRecord> = {}): CveRecord {
  return {
    cveId: id,
    description: `Descripción de ${id}`,
    publishedAt: NOW,
    lastModifiedAt: NOW,
    best: { score: 9.8, source: "nvd_primary", cvssVersion: "3.1", vector: "CVSS:3.1/AV:N" },
    kev: false,
    affected: [{ part: "a", vendor: "f5", product: "nginx", version: null, versionEndExcluding: "1.25.0" }],
    source: "nvd",
    ...overrides,
  };
}

class FakeSource implements ICveSource {
  windows: { start: Date; end: Date }[] = [];
  products: string[] = [];
  modified: CveRecord[] = [];
  byProduct: CveRecord[] = [];
  failWindow = false;
  async fetchModified(start: Date, end: Date) {
    this.windows.push({ start, end });
    if (this.failWindow) throw new Error("NVD respondió 503");
    return this.modified;
  }
  async fetchByProduct(part: string, vendor: string, product: string) {
    this.products.push(`${part}:${vendor}:${product}`);
    return this.byProduct;
  }
}

class FakeSender implements ICveAlertSender {
  alerts: { alert: CveAlert; recipients: string[] }[] = [];
  async send(alert: CveAlert, recipients: string[]) {
    this.alerts.push({ alert, recipients });
    return { emailSent: true, channelsNotified: 0 };
  }
}

interface Setup {
  db: SqliteDb;
  source: FakeSource;
  euvd: FakeSource;
  sender: FakeSender;
  useCase: RunVulnCheckUseCase;
  settings: SqliteVulnerabilitySettingsRepository;
  components: SqliteMonitorComponentRepository;
  findings: SqliteCveFindingRepository;
}

function setup(extra: { kev?: IKevCatalog; openCti?: IOpenCtiClient } = {}): Setup {
  const db = openTestDb();
  db.run("INSERT INTO users (id, email, username, password_hash, role, created_at, updated_at) VALUES (?, 'a@azkin.test', 'admin', 'h', 'admin', 0, 0)", [ADMIN]);
  for (const id of [WEB1, WEB2]) {
    db.run("INSERT INTO monitors (id, user_id, name, type, target, notification_ids, created_at, updated_at) VALUES (?, ?, ?, 'http', 'https://x.test', ?, 0, 0)", [
      id,
      ADMIN,
      `Sitio ${id.slice(-1)}`,
      JSON.stringify(["bbbbbbbbbbbbbbbbbbbbbbb1"]),
    ]);
  }
  const source = new FakeSource();
  const euvd = new FakeSource();
  const sender = new FakeSender();
  const settings = new SqliteVulnerabilitySettingsRepository(db, PLAINTEXT_SECRETS);
  const components = new SqliteMonitorComponentRepository(db);
  const findings = new SqliteCveFindingRepository(db);
  const useCase = new RunVulnCheckUseCase({
    settings,
    components,
    findings,
    monitors: new SqliteMonitorRepository(db, PLAINTEXT_SECRETS),
    cveSource: source,
    euvdSource: euvd,
    alertSender: sender,
    defaultRecipients: async () => ["alertas@azkin.test"],
    timeZone: "UTC",
    kevCatalog: extra.kev,
    openCti: extra.openCti,
  });
  return { db, source, euvd, sender, useCase, settings, components, findings };
}

function nginx(monitorId: string, version = "1.24.0", overrides: Partial<NewMonitorComponent> = {}): NewMonitorComponent {
  return {
    monitorId,
    kind: "application",
    name: "nginx",
    vendor: "f5",
    product: "nginx",
    version,
    versionConfidence: "exact",
    cpe: `cpe:2.3:a:f5:nginx:${version}:*:*:*:*:*:*:*`,
    status: "auto",
    source: "http_header",
    ruleId: "nginx",
    detectionKey: "f5:nginx",
    evidence: [],
    osContext: null,
    matchOs: false,
    firstSeenAt: NOW,
    lastSeenAt: NOW,
    ...overrides,
  };
}

/** Componente ya revisado (sin carga inicial pendiente). */
async function checked(s: Setup, data: NewMonitorComponent) {
  const c = await s.components.create(data);
  await s.components.update(c.id, { cveCheckedCpe: c.cpe });
  return c;
}

test("tick: apagado no hace nada; corre al pasar el intervalo desde la última, una sola réplica gana y forzar reinicia la cuenta", async () => {
  const s = setup();
  assert.equal(await s.useCase.tick(NOW), null);
  await s.settings.update({ updatedById: ADMIN, enabled: true, vulnCheckIntervalHours: 3 });
  // Nunca corrió: el primer tick la programa para ya y el siguiente la corre.
  assert.equal(await s.useCase.tick(NOW), null);
  assert.equal((await s.settings.get()).nextVulnCheckAt?.toISOString(), NOW.toISOString());

  // Otra réplica sobre la misma base.
  const replicaB = new RunVulnCheckUseCase({
    settings: new SqliteVulnerabilitySettingsRepository(s.db, PLAINTEXT_SECRETS),
    components: s.components,
    findings: s.findings,
    monitors: new SqliteMonitorRepository(s.db, PLAINTEXT_SECRETS),
    cveSource: new FakeSource(),
    alertSender: new FakeSender(),
    defaultRecipients: async () => [],
    timeZone: "UTC",
  });
  const [a, b] = await Promise.all([s.useCase.tick(NOW), replicaB.tick(NOW)]);
  assert.equal([a, b].filter((r) => r !== null).length, 1, "solo una réplica corre la ventana");
  assert.equal((await s.settings.get()).nextVulnCheckAt?.getTime(), NOW.getTime() + 3 * HOUR);
  assert.equal(await s.useCase.tick(new Date(NOW.getTime() + 3 * HOUR - 60_000)), null, "antes del intervalo no corre");

  // Forzada a la hora: la siguiente pasa a tres horas de ésta.
  const forced = new Date(NOW.getTime() + HOUR);
  await s.useCase.run(forced);
  assert.equal((await s.settings.get()).nextVulnCheckAt?.getTime(), forced.getTime() + 3 * HOUR);
  s.db.close();
});

test("ventana: desde el fin anterior menos 15 min; una alerta por CVE con todos sus monitores; no se repite", async () => {
  const s = setup();
  await s.settings.update({ updatedById: ADMIN, enabled: true });
  await checked(s, nginx(WEB1));
  await checked(s, nginx(WEB2));
  await checked(s, nginx(WEB2, "1.26.0", { detectionKey: "otro" }));
  s.source.modified = [cve("CVE-2024-1"), cve("CVE-2024-2", { best: { score: 8.1, source: "cna", cvssVersion: "3.1", vector: "" } })];

  const first = await s.useCase.run(NOW);
  assert.deepEqual(first?.errors, []);
  assert.equal(s.source.windows[0].start.getTime(), NOW.getTime() - 2 * HOUR - NVD_WINDOW_OVERLAP_MS, "primera vez: el intervalo hacia atrás");
  assert.equal(s.sender.alerts.length, 1, "el de 8.1 queda bajo el umbral");
  const { alert, recipients } = s.sender.alerts[0];
  assert.deepEqual(recipients, ["alertas@azkin.test"]);
  assert.equal(alert.cve.cveId, "CVE-2024-1");
  assert.deepEqual(alert.monitors.map((m) => m.id).sort(), [WEB1, WEB2]);
  assert.deepEqual(alert.monitors[0].notificationIds, ["bbbbbbbbbbbbbbbbbbbbbbb1"]);
  assert.deepEqual(alert.cve.affected, [{ name: "nginx", version: "1.24.0" }]);
  assert.equal((await s.settings.get()).nvdWindowEnd?.getTime(), NOW.getTime());

  // La siguiente corrida trae el mismo CVE por el solape: no se vuelve a avisar.
  const later = new Date(NOW.getTime() + 2 * HOUR);
  await s.useCase.run(later);
  assert.equal(s.source.windows[1].start.getTime(), NOW.getTime() - NVD_WINDOW_OVERLAP_MS);
  assert.equal(s.sender.alerts.length, 1);
  // Los de 8.1 también quedan guardados (bajo el umbral, sin aviso).
  const stored = await s.findings.find();
  assert.equal(stored.length, 4);
  assert.deepEqual(stored.filter((f) => f.cveId === "CVE-2024-2").map((f) => f.notifiedAt), [null, null]);
  s.db.close();
});

test("si NVD falla la ventana no avanza y el error queda visible", async () => {
  const s = setup();
  await s.settings.update({ updatedById: ADMIN, enabled: true });
  await s.settings.advanceNvdWindow(null, new Date(NOW.getTime() - 4 * HOUR));
  s.source.failWindow = true;
  const result = await s.useCase.run(NOW);
  assert.match(result!.errors[0], /NVD respondió 503/);
  const settings = await s.settings.get();
  assert.equal(settings.nvdWindowEnd?.getTime(), NOW.getTime() - 4 * HOUR);
  assert.match(settings.lastVulnCheckError ?? "", /503/);

  s.source.failWindow = false;
  await s.useCase.run(NOW);
  assert.equal(s.source.windows.at(-1)?.start.getTime(), NOW.getTime() - 4 * HOUR - NVD_WINDOW_OVERLAP_MS);
  assert.equal((await s.settings.get()).lastVulnCheckError, null);
  s.db.close();
});

test("con más de 7 días de atraso se pide en tramos de 7 días", async () => {
  const s = setup();
  await s.settings.update({ updatedById: ADMIN, enabled: true });
  await s.settings.advanceNvdWindow(null, new Date(NOW.getTime() - 16 * 24 * HOUR));
  await s.useCase.run(NOW);
  assert.equal(s.source.windows.length, 3);
  for (const w of s.source.windows) assert.ok(w.end.getTime() - w.start.getTime() <= 7 * 24 * HOUR + NVD_WINDOW_OVERLAP_MS);
  assert.equal(s.source.windows.at(-1)?.end.getTime(), NOW.getTime());
  s.db.close();
});

test("escalamiento: entra a KEV o la puntuación cruza el umbral → segunda alerta; ignorados no avisan", async () => {
  const s = setup();
  await s.settings.update({ updatedById: ADMIN, enabled: true, scoreThreshold: 7 });
  await checked(s, nginx(WEB1));
  s.source.modified = [cve("CVE-2024-1"), cve("CVE-2024-2", { best: { score: 7.5, source: "cna", cvssVersion: "3.1", vector: "" } }), cve("CVE-2024-3")];
  await s.useCase.run(NOW);
  assert.equal(s.sender.alerts.length, 3);
  const third = (await s.findings.find({ cveId: "CVE-2024-3" }))[0];
  await s.findings.setStatus(third.id, "ignored", "Falso positivo");

  await s.settings.update({ updatedById: ADMIN, scoreThreshold: 9 });
  s.source.modified = [
    cve("CVE-2024-1", { kev: true }),
    cve("CVE-2024-2", { best: { score: 9.1, source: "nvd_primary", cvssVersion: "3.1", vector: "" } }),
    cve("CVE-2024-3", { kev: true }),
  ];
  await s.useCase.run(new Date(NOW.getTime() + HOUR));
  const escalations = s.sender.alerts.slice(3).map((a) => [a.alert.cve.cveId, a.alert.cve.escalation]);
  assert.deepEqual(escalations.sort(), [
    ["CVE-2024-1", "kev"],
    ["CVE-2024-2", "score"],
  ]);
  s.source.modified = [cve("CVE-2024-1", { kev: true })];
  await s.useCase.run(new Date(NOW.getTime() + 2 * HOUR));
  assert.equal(s.sender.alerts.length, 5, "el escalamiento sale una vez");
  s.db.close();
});

test("carga inicial: una alerta resumen por producto y versión; al cambiar de versión se resuelve lo que ya no aplica", async () => {
  const s = setup();
  await s.settings.update({ updatedById: ADMIN, enabled: true });
  const a = await s.components.create(nginx(WEB1, "1.18.0"));
  await s.components.create(nginx(WEB2, "1.18.0"));
  s.source.byProduct = [
    cve("CVE-2021-23017", { affected: [{ part: "a", vendor: "f5", product: "nginx", version: null, versionStartIncluding: "0.6.18", versionEndExcluding: "1.20.1" }] }),
    cve("CVE-2019-1", { affected: [{ part: "a", vendor: "f5", product: "nginx", version: null, versionEndExcluding: "1.16.0" }] }),
    cve("CVE-2022-41741", { best: { score: 9.9, source: "cna", cvssVersion: "3.1", vector: "" }, affected: [{ part: "a", vendor: "f5", product: "nginx", version: null, versionEndExcluding: "1.23.2" }] }),
  ];
  const result = await s.useCase.run(NOW);
  assert.equal(result?.initialLoads, 1);
  assert.deepEqual(s.source.products, ["a:f5:nginx"], "una consulta por producto");
  assert.equal(s.sender.alerts.length, 2, "un resumen por componente (uno por monitor)");
  const summary = s.sender.alerts[0].alert;
  assert.equal(summary.cve.cveId, "CVE-2022-41741, CVE-2021-23017");
  assert.match(summary.cve.description, /^nginx 1\.18\.0 en 1 monitor tiene 2 CVEs críticos conocidos/);
  assert.equal((await s.components.findById(a.id))?.cveCheckedCpe, a.cpe);

  // La siguiente corrida no repite la carga.
  await s.useCase.run(new Date(NOW.getTime() + HOUR));
  assert.equal(s.source.products.length, 1);

  // Sube a 1.22.0: CVE-2021-23017 ya no aplica y se resuelve; el otro sigue.
  await s.components.update(a.id, { version: "1.22.0", cpe: "cpe:2.3:a:f5:nginx:1.22.0:*:*:*:*:*:*:*" });
  await s.useCase.run(new Date(NOW.getTime() + 2 * HOUR));
  const mine = await s.findings.find({ componentIds: [a.id] });
  assert.deepEqual(
    mine.map((f) => [f.cveId, f.status]).sort(),
    [
      ["CVE-2021-23017", "resolved"],
      ["CVE-2022-41741", "open"],
    ],
  );
  assert.equal(s.sender.alerts.length, 2, "lo que ya se avisó no se vuelve a avisar");
  s.db.close();
});

test("un hallazgo resuelto que vuelve a aplicar se reabre y se avisa", async () => {
  const s = setup();
  await s.settings.update({ updatedById: ADMIN, enabled: true });
  await checked(s, nginx(WEB1));
  s.source.modified = [cve("CVE-2024-1")];
  await s.useCase.run(NOW);
  const [f] = await s.findings.find();
  await s.findings.resolveMany([f.id], "prueba");
  await s.useCase.run(new Date(NOW.getTime() + HOUR));
  assert.equal((await s.findings.findById(f.id))?.status, "open");
  assert.equal(s.sender.alerts.length, 2);
  s.db.close();
});

test("catálogo KEV de CISA: marca y escala lo ya avisado, una vez al día", async () => {
  let calls = 0;
  const s = setup({ kev: { fetchCveIds: async () => (calls++, new Set(calls === 1 ? ["CVE-2000-1"] : ["CVE-2024-1"])) } });
  await s.settings.update({ updatedById: ADMIN, enabled: true });
  await checked(s, nginx(WEB1));
  s.source.modified = [cve("CVE-2024-1")];
  await s.useCase.run(NOW);
  assert.equal(s.sender.alerts.length, 1);
  assert.equal(s.sender.alerts[0].alert.cve.kev, false);

  s.source.modified = [];
  await s.useCase.run(new Date(NOW.getTime() + HOUR));
  assert.equal(calls, 1, "no se baja de nuevo antes de 24 h");
  await s.useCase.run(new Date(NOW.getTime() + 25 * HOUR));
  assert.equal(calls, 2);
  assert.equal(s.sender.alerts.length, 2);
  assert.equal(s.sender.alerts[1].alert.cve.escalation, "kev");
  assert.equal((await s.findings.find())[0].kev, true);
  s.db.close();
});

test("OpenCTI (enrichment): suma EPSS, KEV y su puntuación si es más alta; un fallo no frena la alerta", async () => {
  let fail = false;
  const openCti: IOpenCtiClient = {
    test: async () => ({ version: "7.260803.0", vulnerabilitiesWithSoftware: false, kevPresent: true }),
    enrich: async (_c, ids) => {
      if (fail) throw new Error("OpenCTI no responde");
      return new Map(ids.map((id) => [id, { cveId: id, score: 10, kev: true, epssScore: 0.91 }]));
    },
  };
  const s = setup({ openCti });
  await s.settings.update({ updatedById: ADMIN, enabled: true, openCti: { enabled: true, url: "https://opencti.local", token: "t" } });
  await checked(s, nginx(WEB1));
  s.source.modified = [cve("CVE-2024-1")];
  await s.useCase.run(NOW);
  const { cve: info } = s.sender.alerts[0].alert;
  assert.equal(info.openCtiScore, 10);
  assert.equal(info.epssScore, 0.91);
  assert.equal(info.kev, true);
  const [f] = await s.findings.find();
  assert.equal(f.score, 10);
  assert.equal(f.scoreSource, "opencti");
  assert.ok((await s.settings.get()).openCti.lastSyncAt);

  fail = true;
  s.source.modified = [cve("CVE-2024-2")];
  const result = await s.useCase.run(new Date(NOW.getTime() + HOUR));
  assert.match(result!.errors.join(), /OpenCTI no responde/);
  assert.equal(s.sender.alerts.length, 2);
  s.db.close();
});

test("destinatarios de lista propia", async () => {
  const s = setup();
  await s.settings.update({ updatedById: ADMIN, enabled: true, emailRecipientMode: "custom_list", emailRecipients: ["seg@azkin.test"] });
  await checked(s, nginx(WEB1));
  s.source.modified = [cve("CVE-2024-1")];
  await s.useCase.run(NOW);
  assert.deepEqual(s.sender.alerts[0].recipients, ["seg@azkin.test"]);
  s.db.close();
});

test("S11-21 carga: 500 monitores × 3 componentes frente a 200 CVEs mantiene el event loop p99 < 50 ms", async () => {
  const s = setup();
  await s.settings.update({ updatedById: ADMIN, enabled: true });

  s.db.transaction(() => {
    for (let i = 0; i < 500; i++) {
      const id = i.toString(16).padStart(24, "0");
      s.db.run(
        "INSERT OR IGNORE INTO monitors (id, user_id, name, type, target, notification_ids, created_at, updated_at) VALUES (?, ?, ?, 'http', 'https://load.test', '[]', 0, 0)",
        [id, ADMIN, `Load ${i}`],
      );
      for (const [idx, [prod, vendor, ver]] of ([
        ["nginx", "f5", "1.18.0"],
        ["jquery", "jquery", "3.4.1"],
        ["wordpress", "wordpress", "6.4.2"],
      ] as const).entries()) {
        const safeCid = `c${(i * 10 + idx + 1).toString(16).padStart(23, "0")}`;
        s.db.run(
          `INSERT INTO monitor_components (id, monitor_id, kind, name, vendor, product, version, version_confidence, cpe, status, source, evidence, version_history, missed_runs, match_os, first_seen_at, last_seen_at, created_at, updated_at)
           VALUES (?, ?, 'application', ?, ?, ?, ?, 'exact', ?, 'auto', 'http_header', '[]', '[]', 0, 0, 0, 0, 0, 0)`,
          [safeCid, id, prod, vendor, prod, ver, `cpe:2.3:a:${vendor}:${prod}:${ver}`],
        );
      }
    }
  });

  // 200 CVEs: uno crítico coincidente sobre nginx + 199 de ruido
  s.source.modified = [
    cve("CVE-2026-99999"),
    ...Array.from({ length: 199 }, (_, k) =>
      cve(`CVE-2026-${10000 + k}`, {
        affected: [{ part: "a", vendor: "other", product: `pkg${k}`, version: null, versionEndExcluding: "2.0.0" }],
      }),
    ),
  ];

  const loop = monitorEventLoopDelay({ resolution: 1 });
  loop.enable();
  const res = await s.useCase.run(NOW);
  loop.disable();

  const p99Ms = loop.percentile(99) / 1e6;
  assert.ok(res && res.findingsUpserted === 500, `Esperados 500 hallazgos, obtenidos ${res?.findingsUpserted}`);
  assert.ok(p99Ms < 50, `Event loop p99 excedido: ${p99Ms.toFixed(2)} ms`);
  s.db.close();
});

test("EUVD: modo fallback solo consulta EUVD si NVD falla; modo solo-EUVD y modo both funcionan independientes", async () => {
  const s = setup();
  const comp = await s.components.create(nginx(WEB1));
  await s.components.update(comp.id, { cveCheckedCpe: comp.cpe });

  // 1) Ambos habilitados en 'fallback' y NVD sano: NO consulta EUVD.
  await s.settings.update({ updatedById: ADMIN, enabled: true, nvdEnabled: true, euvdEnabled: true, cveSourceMode: "fallback" });
  s.source.modified = [cve("CVE-2026-10001")];
  s.euvd.modified = [cve("EUVD-2026-20001", { source: "euvd", best: { score: 9.5, source: "euvd", cvssVersion: "4.0", vector: "CVSS:4.0/AV:N" } })];
  await s.useCase.run(NOW);
  assert.equal(s.source.windows.length, 1);
  assert.equal(s.euvd.windows.length, 0);

  // 2) NVD cae en 'fallback': EUVD toma la posta y guarda el hallazgo EUVD-*.
  s.source.failWindow = true;
  await s.useCase.run(new Date(NOW.getTime() + 2 * HOUR));
  assert.equal(s.euvd.windows.length, 1);
  const afterFallback = await s.findings.find();
  assert.ok(afterFallback.some((f) => f.cveId === "EUVD-2026-20001" && f.source === "euvd"));

  // 3) Solo EUVD (NVD apagado).
  await s.settings.update({ updatedById: ADMIN, nvdEnabled: false, euvdEnabled: true });
  await s.useCase.run(new Date(NOW.getTime() + 4 * HOUR));
  assert.equal(s.euvd.windows.length, 2);

  // 4) Modo 'both': corre NVD + EUVD en paralelo y conserva el código europeo euvdId.
  s.source.failWindow = false;
  await s.settings.update({ updatedById: ADMIN, nvdEnabled: true, euvdEnabled: true, cveSourceMode: "both" });
  s.euvd.modified = [
    cve("CVE-2026-10001", { euvdId: "EUVD-2026-11111", source: "euvd", best: { score: 9.8, source: "euvd", cvssVersion: "3.1", vector: "CVSS:3.1/AV:N" } }),
    cve("CVE-LOW-2026", { euvdId: "EUVD-2026-22222", source: "euvd", best: { score: 6.5, source: "euvd", cvssVersion: "3.1", vector: "CVSS:3.1/AV:N" } }),
  ];
  await s.useCase.run(new Date(NOW.getTime() + 6 * HOUR));
  assert.equal(s.euvd.windows.length, 3);
  const withEuvd = (await s.findings.find({ cveId: "CVE-2026-10001" }))[0];
  assert.equal(withEuvd?.euvdId, "EUVD-2026-11111");

  // 5) Al subir el umbral y re-correr carga inicial, los hallazgos previos bajo el nuevo umbral
  //    conservan su estado abierto y reciben igualmente su código europeo euvdId.
  await s.components.update(comp.id, { cveCheckedCpe: null });
  await s.settings.update({ updatedById: ADMIN, scoreThreshold: 9.9 });
  s.source.byProduct = [cve("CVE-2026-33333", { best: { score: 6.5, source: "nvd_primary", cvssVersion: "3.1", vector: "CVSS:3.1/AV:N" } })];
  s.euvd.byProduct = [cve("CVE-2026-33333", { euvdId: "EUVD-2026-33333", source: "euvd", best: { score: 6.5, source: "euvd", cvssVersion: "3.1", vector: "CVSS:3.1/AV:N" } })];
  const lowExisting = (await s.findings.upsert({
    monitorId: WEB1,
    componentId: comp.id,
    cveId: "CVE-2026-33333",
    score: 6.5,
    scoreSource: "nvd_primary",
    cvssVersion: "3.1",
    vector: "CVSS:3.1/AV:N",
    description: "Bajo umbral",
    kev: false,
    epssScore: null,
    backportPossible: false,
    source: "nvd",
    publishedAt: NOW,
    lastModifiedAt: NOW,
  })).finding;
  await s.useCase.run(new Date(NOW.getTime() + 8 * HOUR));
  const afterRaise = await s.findings.findById(lowExisting.id);
  assert.equal(afterRaise?.status, "open");
  assert.equal(afterRaise?.euvdId, "EUVD-2026-33333");
  s.db.close();
});

test("QA-065: en modo 'both' EUVD no pisa los datos de NVD ni duplica el aviso; suma KEV y EPSS aunque su puntuación quede bajo el umbral", async () => {
  const s = setup();
  await checked(s, nginx(WEB1));
  await s.settings.update({ updatedById: ADMIN, enabled: true, nvdEnabled: true, euvdEnabled: true, cveSourceMode: "both", scoreThreshold: 9 });
  s.source.modified = [cve("CVE-2026-10001", { description: "Texto de NVD" })];
  s.euvd.modified = [
    cve("CVE-2026-10001", {
      euvdId: "EUVD-2026-11111",
      source: "euvd",
      description: "Texto de EUVD",
      kev: true,
      epssScore: 0.42,
      best: { score: 5.1, source: "euvd", cvssVersion: "4.0", vector: "CVSS:4.0/AV:L" },
    }),
  ];
  const result = await s.useCase.run(NOW);
  assert.equal(result?.alertsSent, 1, "una sola alerta por el CVE");
  assert.equal(s.sender.alerts.length, 1);
  assert.equal(s.sender.alerts[0].alert.cve.kev, true, "el aviso de NVD sale con la marca KEV de EUVD");

  const [finding] = await s.findings.find({ cveId: "CVE-2026-10001" });
  assert.equal(finding.source, "nvd");
  assert.equal(finding.score, 9.8);
  assert.equal(finding.scoreSource, "nvd_primary");
  assert.equal(finding.vector, "CVSS:3.1/AV:N");
  assert.equal(finding.description, "Texto de NVD");
  assert.equal(finding.euvdId, "EUVD-2026-11111");
  assert.equal(finding.kev, true);
  assert.equal(finding.epssScore, 0.42);
  s.db.close();
});

test("QA-075: en 'fallback', EUVD arranca desde donde quedó NVD y no desde su cursor viejo", async () => {
  const s = setup();
  await checked(s, nginx(WEB1));
  const oldEuvd = new Date(NOW.getTime() - 30 * 24 * HOUR);
  const recentNvd = new Date(NOW.getTime() - 3 * HOUR);
  await s.settings.update({ updatedById: ADMIN, enabled: true, nvdEnabled: true, euvdEnabled: true, cveSourceMode: "fallback" });
  assert.ok(await s.settings.advanceEuvdWindow(null, oldEuvd));
  assert.ok(await s.settings.advanceNvdWindow(null, recentNvd));
  s.source.failWindow = true;
  await s.useCase.run(NOW);
  assert.equal(s.euvd.windows.length, 1, "un solo tramo, no 30 días en tramos de 7");
  assert.equal(s.euvd.windows[0].start.getTime(), recentNvd.getTime() - 15 * 60 * 1000);
  assert.equal((await s.settings.get()).euvdWindowEnd?.getTime(), NOW.getTime());
  s.db.close();
});

test("QA-066: un producto demasiado amplio en EUVD queda pendiente sin frenar la carga inicial de los demás", async () => {
  const s = setup();
  await s.components.create(nginx(WEB1));
  await s.components.create({
    ...nginx(WEB2, "2.4.58"),
    name: "Apache",
    vendor: "apache",
    product: "http_server",
    cpe: "cpe:2.3:a:apache:http_server:2.4.58:*:*:*:*:*:*:*",
    detectionKey: "apache:http_server",
  });
  await s.settings.update({ updatedById: ADMIN, enabled: true, nvdEnabled: false, euvdEnabled: true });
  s.euvd.fetchByProduct = async (part: string, vendor: string, product: string) => {
    s.euvd.products.push(`${part}:${vendor}:${product}`);
    if (product === "nginx") throw new CveQueryTooBroadError("demasiados resultados");
    return [];
  };
  const result = await s.useCase.run(NOW);
  assert.equal(s.euvd.products.length, 2, "siguió con el segundo producto");
  assert.equal(result?.initialLoads, 1);
  const comps = await s.components.find();
  assert.equal(comps.find((c) => c.product === "nginx")?.cveCheckedCpe, null, "nginx queda pendiente");
  assert.ok(comps.find((c) => c.product === "http_server")?.cveCheckedCpe);
  s.db.close();
});

test("runningSinceAt: marca la revisión en curso desde que arranca y se limpia al terminar", async () => {
  const s = setup();
  await s.settings.update({ updatedById: ADMIN, enabled: true });
  assert.equal(s.useCase.runningSinceAt(), null);
  const running = s.useCase.run(NOW);
  assert.ok(s.useCase.runningSinceAt() instanceof Date, "se marca antes del primer await");
  assert.equal(await s.useCase.run(NOW), null, "no corre dos a la vez");
  await running;
  assert.equal(s.useCase.runningSinceAt(), null);
  s.db.close();
});

test("bajo el umbral: se guarda abierto sin avisar, y avisa si después NVD lo sube sobre el umbral", async () => {
  const s = setup();
  await s.settings.update({ updatedById: ADMIN, enabled: true, scoreThreshold: 9 });
  await checked(s, nginx(WEB1));
  const medium = { score: 6.5, source: "nvd_primary" as const, cvssVersion: "3.1" as const, vector: "CVSS:3.1/AV:N" };
  s.source.modified = [cve("CVE-2024-7", { best: medium }), cve("CVE-NO-VALIDO", { best: medium })];

  const first = await s.useCase.run(NOW);
  assert.deepEqual(first?.errors, [], "un identificador inválido no corta la revisión");
  const [low] = await s.findings.find();
  assert.equal(low.cveId, "CVE-2024-7");
  assert.equal(low.status, "open");
  assert.equal(low.score, 6.5);
  assert.equal(low.notifiedAt, null);
  assert.equal(s.sender.alerts.length, 0);

  s.source.modified = [cve("CVE-2024-7", { best: { ...medium, score: 9.8 } })];
  await s.useCase.run(new Date(NOW.getTime() + 2 * HOUR));
  assert.equal(s.sender.alerts.length, 1);
  assert.equal(s.sender.alerts[0].alert.cve.cveId, "CVE-2024-7");
  s.db.close();
});

test("informativos (0.0) no se guardan; de severidad baja en adelante sí", async () => {
  const s = setup();
  await s.settings.update({ updatedById: ADMIN, enabled: true });
  await checked(s, nginx(WEB1));
  const scored = (score: number) => ({ score, source: "nvd_primary" as const, cvssVersion: "3.1" as const, vector: "CVSS:3.1/AV:N" });
  s.source.modified = [cve("CVE-2024-10", { best: scored(0) }), cve("CVE-2024-11", { best: scored(2.1) })];
  await s.useCase.run(NOW);
  assert.deepEqual((await s.findings.find()).map((f) => f.cveId), ["CVE-2024-11"]);
  s.db.close();
});

test("recheckInventory: al cambiar la versión resuelve lo que ya no aplica y trae lo de la nueva, sin tocar las ventanas", async () => {
  const s = setup();
  await s.settings.update({ updatedById: ADMIN, enabled: true });
  const component = await s.components.create(nginx(WEB1, "1.24.0"));
  s.source.byProduct = [
    cve("CVE-2024-20", { affected: [{ part: "a", vendor: "f5", product: "nginx", version: null, versionEndExcluding: "1.25.0" }] }),
    cve("CVE-2024-21", { affected: [{ part: "a", vendor: "f5", product: "nginx", version: null, versionEndExcluding: "1.27.0" }] }),
  ];

  await s.useCase.recheckInventory(NOW);
  assert.deepEqual((await s.findings.find({ statuses: ["open"] })).map((f) => f.cveId).sort(), ["CVE-2024-20", "CVE-2024-21"]);
  assert.equal(s.source.windows.length, 0, "no consulta la ventana periódica");
  assert.equal((await s.settings.get()).lastVulnCheckAt, null, "no cuenta como revisión completa");

  await s.components.update(component.id, { version: "1.26.0", cpe: "cpe:2.3:a:f5:nginx:1.26.0:*:*:*:*:*:*:*" });
  await s.useCase.recheckInventory(new Date(NOW.getTime() + HOUR));
  const byCve = new Map((await s.findings.find()).map((f) => [f.cveId, f.status]));
  assert.equal(byCve.get("CVE-2024-20"), "resolved", "la 1.26.0 ya no está en el rango");
  assert.equal(byCve.get("CVE-2024-21"), "open");
  assert.equal(s.sender.alerts.length, 1, "lo que sigue aplicando no se vuelve a avisar");
  s.db.close();
});

test("un componente que ya no se puede contrastar resuelve sus hallazgos; uno que perdió la versión no", async () => {
  const s = setup();
  await s.settings.update({ updatedById: ADMIN, enabled: true });
  const a = await checked(s, nginx(WEB1));
  const b = await checked(s, nginx(WEB2));
  s.source.modified = [cve("CVE-2024-30")];
  await s.useCase.run(NOW);
  assert.equal((await s.findings.find({ statuses: ["open"] })).length, 2);

  await s.components.update(a.id, { status: "suggested" });
  await s.components.update(b.id, { version: null });
  s.source.modified = [];
  await s.useCase.run(new Date(NOW.getTime() + 2 * HOUR));
  const byMonitor = new Map((await s.findings.find()).map((f) => [f.monitorId, f.status]));
  assert.equal(byMonitor.get(WEB1), "resolved");
  assert.equal(byMonitor.get(WEB2), "open");
  s.db.close();
});

test("modo respaldo con NVD sano: la carga inicial suma el código EUVD sin agregar CVE que solo traiga EUVD", async () => {
  const s = setup();
  await s.settings.update({ updatedById: ADMIN, enabled: true, nvdEnabled: true, euvdEnabled: true, cveSourceMode: "fallback" });
  await s.components.create(nginx(WEB1));
  s.source.byProduct = [cve("CVE-2024-40")];
  s.euvd.byProduct = [
    cve("CVE-2024-40", { euvdId: "EUVD-2024-40", source: "euvd" }),
    cve("CVE-2024-41", { euvdId: "EUVD-2024-41", source: "euvd" }),
  ];
  await s.useCase.run(NOW);
  const found = await s.findings.find();
  assert.deepEqual(found.map((f) => [f.cveId, f.euvdId, f.source]), [["CVE-2024-40", "EUVD-2024-40", "nvd"]]);
  s.db.close();
});
