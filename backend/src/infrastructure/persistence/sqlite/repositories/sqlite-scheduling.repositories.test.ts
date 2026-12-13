// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { openTestDb } from "../../../../test-support/sqlite-test-db";
import { SqliteDb } from "../sqlite-db";
import { SqliteMaintenanceRepository } from "./sqlite-maintenance.repository";
import { SqliteReportDefinitionRepository } from "./sqlite-report-definition.repository";
import { CreateReportDefinitionData } from "../../../../application/ports/repositories/report-definition-repository";
import { setClause } from "./update-set";

const ADMIN = "507f1f77bcf86cd799439011";
const HOUR = 3_600_000;

async function withDb(fn: (db: SqliteDb, clock: { now: number }) => Promise<void>): Promise<void> {
  const db = openTestDb();
  const clock = { now: Date.UTC(2026, 11, 11, 10, 0, 0) };
  try {
    await fn(db, clock);
  } finally {
    db.close();
  }
}

test("setClause omite undefined, conserva null y exige al menos una columna", () => {
  assert.deepEqual(setClause({ a: 1, b: undefined, c: null }), { sql: "a = ?, c = ?", params: [1, null] });
  assert.throws(() => setClause({ a: undefined }), /no hay columnas/);
});

// ── Mantenimiento ───────────────────────────────────────────────────────────────────────────

test("mantenimiento: crear, listar de la más nueva a la más vieja y editar parcialmente", async () => {
  await withDb(async (db, clock) => {
    const repo = new SqliteMaintenanceRepository(db, () => clock.now);
    const a = await repo.create({ createdBy: ADMIN, name: " Deploy ", description: " nota ", scope: [{ type: "all" }], mode: "immediate" });
    clock.now += 1000;
    const b = await repo.create({
      createdBy: ADMIN, name: "Ventana", scope: [{ type: "group", value: "Core" }], mode: "scheduled",
      startAt: new Date(clock.now + HOUR), endAt: new Date(clock.now + 2 * HOUR),
    });
    assert.equal(a.name, "Deploy");
    assert.equal(a.description, "nota");
    assert.equal(a.startAt, null);
    assert.equal(a.closedAt, null);
    assert.equal(b.description, undefined);
    assert.deepEqual(b.scope, [{ type: "group", value: "Core" }]);
    assert.deepEqual((await repo.findAll()).map((w) => w.id), [b.id, a.id]);

    clock.now += 1000;
    const updated = await repo.update(b.id, { name: "Otra", endAt: null });
    assert.equal(updated?.name, "Otra");
    assert.equal(updated?.endAt, null);
    assert.equal(updated?.startAt?.getTime(), b.startAt?.getTime());
    assert.equal(updated?.updatedAt.getTime(), clock.now);
    assert.equal(await repo.update("basura", { name: "x" }), null);
    assert.equal(await repo.findById("basura"), null);
    assert.deepEqual(await repo.findById(a.id), a);
  });
});

test("mantenimiento: findActive respeta modo, rango y cierre manual", async () => {
  await withDb(async (db, clock) => {
    const repo = new SqliteMaintenanceRepository(db, () => clock.now);
    const t = clock.now;
    const open = await repo.create({ createdBy: ADMIN, name: "abierta", scope: [], mode: "immediate" });
    const autoEnd = await repo.create({ createdBy: ADMIN, name: "auto", scope: [], mode: "immediate", endAt: new Date(t + HOUR) });
    const scheduled = await repo.create({ createdBy: ADMIN, name: "prog", scope: [], mode: "scheduled", startAt: new Date(t + HOUR), endAt: new Date(t + 2 * HOUR) });
    const closed = await repo.create({ createdBy: ADMIN, name: "cerrada", scope: [], mode: "immediate" });
    assert.equal((await repo.close(closed.id))?.closedAt?.getTime(), t);
    assert.equal(await repo.close("basura"), null);

    assert.deepEqual((await repo.findActive()).map((w) => w.id), [open.id, autoEnd.id]);
    clock.now = t + HOUR;
    assert.deepEqual((await repo.findActive()).map((w) => w.id), [open.id, autoEnd.id, scheduled.id]);
    clock.now = t + HOUR + 1;
    assert.deepEqual((await repo.findActive()).map((w) => w.id), [open.id, scheduled.id]);
    clock.now = t + 2 * HOUR + 1;
    assert.deepEqual((await repo.findActive()).map((w) => w.id), [open.id]);

    assert.equal(await repo.delete(open.id), true);
    assert.equal(await repo.delete(open.id), false);
  });
});

// ── Definiciones de informes ────────────────────────────────────────────────────────────────

function daily(overrides: Partial<CreateReportDefinitionData> = {}): CreateReportDefinitionData {
  return {
    createdBy: ADMIN, name: " Diario ", enabled: true, frequency: "daily", scope: [{ type: "all" }], hour: 8, minute: 30,
    timezone: "America/Lima", recipientMode: "custom_list", recipientEmails: ["a@example.com"], nextRunAt: null, ...overrides,
  };
}

test("informes: crear, listar, habilitadas y edición parcial", async () => {
  await withDb(async (db, clock) => {
    const repo = new SqliteReportDefinitionRepository(db, "Europe/Madrid", () => clock.now);
    const a = await repo.create(daily());
    clock.now += 1000;
    const b = await repo.create(daily({ name: "Mensual", frequency: "monthly", dayOfMonth: 31, enabled: false, nextRunAt: new Date(clock.now + HOUR) }));
    assert.equal(a.name, "Diario");
    assert.equal(a.minute, 30);
    assert.equal(a.dayOfWeek, undefined);
    assert.equal(a.timezone, "America/Lima");
    assert.deepEqual(a.recipientEmails, ["a@example.com"]);
    assert.equal(a.lastSentAt, null);
    assert.equal(a.lastError, null);
    assert.equal(b.dayOfMonth, 31);
    assert.equal(b.enabled, false);

    assert.deepEqual((await repo.findAll()).map((d) => d.id), [b.id, a.id]);
    assert.deepEqual((await repo.findEnabled()).map((d) => d.id), [a.id]);

    const updated = await repo.update(a.id, { enabled: false, hour: 9, recipientEmails: [], name: undefined });
    assert.equal(updated?.enabled, false);
    assert.equal(updated?.hour, 9);
    assert.equal(updated?.name, "Diario");
    assert.deepEqual(updated?.recipientEmails, []);

    // Filas migradas sin zona horaria usan la zona por defecto.
    db.run("UPDATE report_definitions SET timezone = NULL WHERE id = ?", [a.id]);
    assert.equal((await repo.findById(a.id))?.timezone, "Europe/Madrid");
  });
});

test("informes: claimRun reclama una sola vez y solo si está habilitada", async () => {
  await withDb(async (db, clock) => {
    const repo = new SqliteReportDefinitionRepository(db, "UTC", () => clock.now);
    const due = new Date(clock.now);
    const next = new Date(clock.now + 24 * HOUR);
    const def = await repo.create(daily({ nextRunAt: due }));

    const claims = await Promise.all([repo.claimRun(def.id, due, next), repo.claimRun(def.id, due, next)]);
    assert.deepEqual(claims.sort(), [false, true]);
    assert.equal((await repo.findById(def.id))?.nextRunAt?.getTime(), next.getTime());

    await repo.update(def.id, { enabled: false });
    assert.equal(await repo.claimRun(def.id, next, new Date(next.getTime() + HOUR)), false);
    assert.equal(await repo.claimRun("basura", next, next), false);
  });
});

test("informes: nextRunAt, envío correcto y error truncado", async () => {
  await withDb(async (db, clock) => {
    const repo = new SqliteReportDefinitionRepository(db, "UTC", () => clock.now);
    const def = await repo.create(daily());
    await repo.setNextRunAt(def.id, new Date(clock.now + HOUR));
    assert.equal((await repo.findById(def.id))?.nextRunAt?.getTime(), clock.now + HOUR);
    await repo.setNextRunAt(def.id, null);
    assert.equal((await repo.findById(def.id))?.nextRunAt, null);

    await repo.markFailed(def.id, "x".repeat(600));
    assert.equal((await repo.findById(def.id))?.lastError?.length, 500);
    await repo.markSent(def.id, new Date(clock.now));
    const sent = await repo.findById(def.id);
    assert.equal(sent?.lastSentAt?.getTime(), clock.now);
    assert.equal(sent?.lastError, null);

    await repo.markSent("basura", new Date());
    assert.equal(await repo.delete(def.id), true);
  });
});
