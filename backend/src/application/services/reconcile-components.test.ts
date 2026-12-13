// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { DetectedComponent, IMonitorComponent } from "../../domain/entities/monitor-component";
import { reconcileComponents } from "./reconcile-components";

const MONITOR = "aaaaaaaaaaaaaaaaaaaaaaa1";
const T0 = new Date("2026-12-01T00:00:00Z");
const NOW = new Date("2026-12-12T00:00:00Z");
let seq = 0;

function detected(overrides: Partial<DetectedComponent> = {}): DetectedComponent {
  return {
    ruleId: "nginx",
    detectionKey: "f5:nginx",
    kind: "application",
    name: "nginx",
    vendor: "f5",
    product: "nginx",
    version: "1.24.0",
    versionConfidence: "exact",
    cpe: "cpe:2.3:a:f5:nginx:1.24.0:*:*:*:*:*:*:*",
    source: "http_header",
    evidence: [{ source: "http_header", text: "server: nginx/1.24.0" }],
    osContext: null,
    matchOs: false,
    cpeLookup: null,
    ...overrides,
  };
}

function stored(overrides: Partial<IMonitorComponent> = {}): IMonitorComponent {
  const d = detected();
  return {
    id: `c${(++seq).toString().padStart(23, "0")}`,
    monitorId: MONITOR,
    kind: d.kind,
    name: d.name,
    vendor: d.vendor,
    product: d.product,
    version: d.version,
    versionConfidence: d.versionConfidence,
    cpe: d.cpe,
    status: "auto",
    source: d.source,
    ruleId: d.ruleId,
    detectionKey: d.detectionKey,
    evidence: d.evidence,
    versionHistory: [],
    missedRuns: 0,
    osContext: null,
    matchOs: false,
    versionDrift: null,
    inheritFromMonitorId: null,
    cveCheckedCpe: null,
    firstSeenAt: T0,
    lastSeenAt: T0,
    confirmedAt: null,
    confirmedById: null,
    createdAt: T0,
    updatedAt: T0,
    ...overrides,
  };
}

test("lo nuevo entra como auto si la versión es exacta y hay CPE, y si no como sugerencia", () => {
  const { changes } = reconcileComponents(MONITOR, [], [detected(), detected({ detectionKey: "php", vendor: "php", product: "php", version: "8", versionConfidence: "partial", cpe: null })], NOW);
  assert.deepEqual(
    changes.inserts.map((c) => [c.product, c.status]),
    [
      ["nginx", "auto"],
      ["php", "suggested"],
    ],
  );
  assert.equal(changes.inserts[0].firstSeenAt, NOW);
});

test("visto de nuevo con la misma versión: solo se refresca y se pone en cero lo perdido", () => {
  const e = stored({ missedRuns: 2 });
  const r = reconcileComponents(MONITOR, [e], [detected()], NOW);
  assert.deepEqual(r.changes.inserts, []);
  assert.equal(r.changes.updates.length, 1);
  const patch = r.changes.updates[0].patch;
  assert.equal(patch.lastSeenAt, NOW);
  assert.equal(patch.missedRuns, 0);
  assert.equal(patch.version, undefined);
  assert.deepEqual(r.versionChangedIds, []);
});

test("auto que cambió de versión: se actualiza, queda en el historial y se marca para reevaluar", () => {
  const e = stored();
  const r = reconcileComponents(MONITOR, [e], [detected({ version: "1.25.3", cpe: "cpe:2.3:a:f5:nginx:1.25.3:*:*:*:*:*:*:*" })], NOW);
  const patch = r.changes.updates[0].patch;
  assert.equal(patch.version, "1.25.3");
  assert.equal(patch.status, "auto");
  assert.deepEqual(patch.versionHistory, [{ version: "1.24.0", from: T0, to: NOW }]);
  assert.deepEqual(r.versionChangedIds, [e.id]);
});

test("el historial guarda como mucho 20 versiones", () => {
  const history = Array.from({ length: 20 }, (_, i) => ({ version: `1.${i}`, from: T0, to: T0 }));
  const r = reconcileComponents(MONITOR, [stored({ versionHistory: history })], [detected({ version: "2.0" })], NOW);
  const saved = r.changes.updates[0].patch.versionHistory!;
  assert.equal(saved.length, 20);
  assert.equal(saved[0].version, "1.1");
  assert.equal(saved.at(-1)?.version, "1.24.0");
});

test("una librería que sube de versión cambia de clave y se empareja por producto", () => {
  const e = stored({ kind: "library", vendor: "jquery", product: "jquery", version: "3.4.1", detectionKey: "jquery:jquery@3.4.1" });
  const r = reconcileComponents(MONITOR, [e], [detected({ kind: "library", vendor: "jquery", product: "jquery", version: "3.7.1", detectionKey: "jquery:jquery@3.7.1" })], NOW);
  assert.deepEqual(r.changes.inserts, []);
  assert.equal(r.changes.updates[0].patch.version, "3.7.1");
  assert.equal(r.changes.updates[0].patch.detectionKey, "jquery:jquery@3.7.1");
});

test("una librería en dos versiones sigue siendo dos componentes", () => {
  const a = stored({ kind: "library", vendor: "jquery", product: "jquery", version: "1.12.4", detectionKey: "jquery:jquery@1.12.4" });
  const b = stored({ kind: "library", vendor: "jquery", product: "jquery", version: "3.7.1", detectionKey: "jquery:jquery@3.7.1" });
  const lib = (version: string) => detected({ kind: "library", vendor: "jquery", product: "jquery", version, detectionKey: `jquery:jquery@${version}` });
  const r = reconcileComponents(MONITOR, [a, b], [lib("1.12.4"), lib("3.7.1")], NOW);
  assert.deepEqual(r.changes.inserts, []);
  assert.deepEqual(r.changes.updates.map((u) => [u.id, u.patch.version]), [
    [a.id, undefined],
    [b.id, undefined],
  ]);
  // Si las dos cambian a la vez no se adivina cuál es cuál: entran como nuevas.
  const r2 = reconcileComponents(MONITOR, [a, b], [lib("1.12.5"), lib("3.7.2")], NOW);
  assert.equal(r2.changes.inserts.length, 2);
});

test("confirmado: no cambia solo; queda la deriva con la fecha en que se vio primero", () => {
  const e = stored({ status: "confirmed" });
  const r = reconcileComponents(MONITOR, [e], [detected({ version: "1.25.3" })], NOW);
  const patch = r.changes.updates[0].patch;
  assert.equal(patch.version, undefined);
  assert.deepEqual(patch.versionDrift, { detectedVersion: "1.25.3", detectedAt: NOW });
  assert.deepEqual(r.versionChangedIds, []);

  const later = new Date(NOW.getTime() + 86_400_000);
  const again = reconcileComponents(MONITOR, [stored({ status: "confirmed", versionDrift: { detectedVersion: "1.25.3", detectedAt: NOW } })], [detected({ version: "1.25.3" })], later);
  assert.equal(again.changes.updates[0].patch.versionDrift?.detectedAt, NOW);

  const back = reconcileComponents(MONITOR, [stored({ status: "confirmed", versionDrift: { detectedVersion: "1.25.3", detectedAt: NOW } })], [detected()], later);
  assert.equal(back.changes.updates[0].patch.versionDrift, null);
});

test("ignorado: sigue ignorado con la misma versión; con otra se sugiere aparte", () => {
  const e = stored({ status: "ignored" });
  const same = reconcileComponents(MONITOR, [e], [detected()], NOW);
  assert.equal(same.changes.updates[0].patch.status, undefined);
  assert.deepEqual(same.changes.inserts, []);

  const other = reconcileComponents(MONITOR, [e], [detected({ version: "1.25.3" })], NOW);
  assert.equal(other.changes.inserts.length, 1);
  assert.equal(other.changes.inserts[0].version, "1.25.3");
  assert.deepEqual(other.changes.updates, [{ id: e.id, patch: { missedRuns: 1 } }]);
});

test("lo que no se ve suma corridas perdidas y a las 3 pasa a gone (solo auto y sugeridos)", () => {
  const auto = stored({ missedRuns: 2 });
  const suggested = stored({ status: "suggested", product: "php", vendor: "php", detectionKey: "php" });
  const confirmed = stored({ status: "confirmed", missedRuns: 5, product: "openssl", vendor: "openssl", detectionKey: "openssl" });
  const manual = stored({ status: "confirmed", source: "manual", product: "mysql", vendor: "oracle", detectionKey: null });
  const gone = stored({ status: "gone", missedRuns: 3, product: "perl", vendor: "perl", detectionKey: "perl" });
  const r = reconcileComponents(MONITOR, [auto, suggested, confirmed, manual, gone], [], NOW);
  assert.deepEqual(r.changes.updates, [
    { id: auto.id, patch: { missedRuns: 3, status: "gone" } },
    { id: suggested.id, patch: { missedRuns: 1 } },
    { id: confirmed.id, patch: { missedRuns: 6 } },
  ]);
  assert.deepEqual(r.goneIds, [auto.id]);
});

test("gone que vuelve a aparecer: revive con el estado que le toca", () => {
  const e = stored({ status: "gone", missedRuns: 3 });
  const r = reconcileComponents(MONITOR, [e], [detected()], NOW);
  const patch = r.changes.updates[0].patch;
  assert.equal(patch.status, "auto");
  assert.equal(patch.missedRuns, 0);
  assert.equal(patch.firstSeenAt, NOW);
});

test("cargado a mano con la misma identidad: no se duplica ni se pisa", () => {
  const manual = stored({ status: "confirmed", source: "manual", detectionKey: null, evidence: [] });
  const r = reconcileComponents(MONITOR, [manual], [detected()], NOW);
  assert.deepEqual(r.changes.inserts, []);
  assert.equal(r.changes.updates[0].patch.detectionKey, undefined);
  assert.equal(r.changes.updates[0].patch.source, undefined);
});

test("el Admin decide matchOs: la detección no lo pisa", () => {
  const e = stored({ kind: "os", vendor: "canonical", product: "ubuntu_linux", version: "22.04", detectionKey: "canonical:ubuntu_linux", matchOs: true });
  const r = reconcileComponents(MONITOR, [e], [detected({ kind: "os", vendor: "canonical", product: "ubuntu_linux", version: "24.04", detectionKey: "canonical:ubuntu_linux", matchOs: false })], NOW);
  assert.equal(r.changes.updates[0].patch.matchOs, undefined);
});

test("dos detecciones con la misma identidad cuentan una vez", () => {
  const r = reconcileComponents(MONITOR, [], [detected(), detected({ detectionKey: "otra" })], NOW);
  assert.equal(r.changes.inserts.length, 1);
});
