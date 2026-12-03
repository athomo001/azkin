// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeNextRunAt,
  computeReportPeriodStart,
  getZonedParts,
  isValidTimeZone,
  zonedTimeToUtc,
} from "./report-schedule";

test("zonedTimeToUtc respeta la zona horaria (Lima = UTC-5)", () => {
  const d = zonedTimeToUtc(2026, 12, 1, 10, 0, "America/Lima");
  assert.equal(d.toISOString(), "2026-12-01T15:00:00.000Z");
});

test("bug 5 am: 10:00 en Lima NO se envía a las 10:00 UTC", () => {
  // Un servidor en UTC justo antes de las 10:00 UTC (= 05:00 en Lima).
  const after = new Date("2026-12-01T09:59:00Z");
  const next = computeNextRunAt({ frequency: "daily", hour: 10, minute: 0, timezone: "America/Lima" }, after);
  assert.equal(next.toISOString(), "2026-12-01T15:00:00.000Z");
  const local = getZonedParts(next, "America/Lima");
  assert.equal(local.hour, 10);
  assert.equal(local.minute, 0);
});

test("daily con minuto exacto: si ya pasó hoy, va a mañana", () => {
  const after = new Date("2026-12-01T15:30:00Z"); // 10:30 Lima
  const next = computeNextRunAt({ frequency: "daily", hour: 10, minute: 15, timezone: "America/Lima" }, after);
  assert.equal(next.toISOString(), "2026-12-02T15:15:00.000Z");
});

test("daily es estrictamente posterior: en el instante exacto salta al día siguiente", () => {
  const after = new Date("2026-12-01T15:00:00Z");
  const next = computeNextRunAt({ frequency: "daily", hour: 10, minute: 0, timezone: "America/Lima" }, after);
  assert.equal(next.toISOString(), "2026-12-02T15:00:00.000Z");
});

test("weekly usa el día de la semana en la zona del usuario, no la del servidor", () => {
  // Lunes 2026-11-30 21:00 Lima = martes 02:00 UTC. Configurado lunes 22:00 Lima.
  const after = new Date("2026-12-01T02:00:00Z");
  const next = computeNextRunAt(
    { frequency: "weekly", hour: 22, minute: 0, dayOfWeek: 1, timezone: "America/Lima" },
    after,
  );
  assert.equal(next.toISOString(), "2026-12-01T03:00:00.000Z"); // lunes 30-nov 22:00 Lima
});

test("weekly: si ya pasó esta semana, va a la siguiente", () => {
  const after = new Date("2026-12-01T16:00:00Z"); // martes 11:00 Lima
  const next = computeNextRunAt(
    { frequency: "weekly", hour: 9, minute: 0, dayOfWeek: 1, timezone: "America/Lima" },
    after,
  );
  assert.equal(next.toISOString(), "2026-12-07T14:00:00.000Z"); // lunes 7-dic 09:00 Lima
});

test("monthly: día 31 en un mes de 30 días cae el último día", () => {
  const after = new Date("2026-11-15T12:00:00Z");
  const next = computeNextRunAt(
    { frequency: "monthly", hour: 8, minute: 0, dayOfMonth: 31, timezone: "UTC" },
    after,
  );
  assert.equal(next.toISOString(), "2026-11-30T08:00:00.000Z");
});

test("monthly: si ya pasó este mes, va al siguiente (cruce de año)", () => {
  const after = new Date("2026-12-20T12:00:00Z");
  const next = computeNextRunAt(
    { frequency: "monthly", hour: 8, minute: 30, dayOfMonth: 5, timezone: "UTC" },
    after,
  );
  assert.equal(next.toISOString(), "2027-01-05T08:30:00.000Z");
});

test("interval: cada 3 días desde la fecha de inicio", () => {
  const schedule = {
    frequency: "interval" as const,
    hour: 7,
    minute: 0,
    intervalDays: 3,
    startDate: "2026-11-01",
    timezone: "UTC",
  };
  // Ocurrencias: 1, 4, 7, ..., 28 nov, 1 dic, 4 dic
  assert.equal(computeNextRunAt(schedule, new Date("2026-12-01T06:00:00Z")).toISOString(), "2026-12-01T07:00:00.000Z");
  assert.equal(computeNextRunAt(schedule, new Date("2026-12-01T07:00:00Z")).toISOString(), "2026-12-04T07:00:00.000Z");
  assert.equal(computeNextRunAt(schedule, new Date("2026-12-02T12:00:00Z")).toISOString(), "2026-12-04T07:00:00.000Z");
});

test("interval: fecha de inicio futura se respeta", () => {
  const next = computeNextRunAt(
    { frequency: "interval", hour: 7, minute: 0, intervalDays: 10, startDate: "2027-01-15", timezone: "UTC" },
    new Date("2026-12-01T00:00:00Z"),
  );
  assert.equal(next.toISOString(), "2027-01-15T07:00:00.000Z");
});

test("DST: Madrid 08:00 en invierno es 07:00 UTC y en verano 06:00 UTC", () => {
  const winter = computeNextRunAt(
    { frequency: "daily", hour: 8, minute: 0, timezone: "Europe/Madrid" },
    new Date("2026-01-10T00:00:00Z"),
  );
  const summer = computeNextRunAt(
    { frequency: "daily", hour: 8, minute: 0, timezone: "Europe/Madrid" },
    new Date("2026-07-10T00:00:00Z"),
  );
  assert.equal(winter.toISOString(), "2026-01-10T07:00:00.000Z");
  assert.equal(summer.toISOString(), "2026-07-10T06:00:00.000Z");
});

test("valida zona horaria y campos requeridos", () => {
  assert.equal(isValidTimeZone("America/Lima"), true);
  assert.equal(isValidTimeZone("Marte/Olympus"), false);
  assert.throws(() => computeNextRunAt({ frequency: "daily", hour: 8, minute: 0, timezone: "Nope/Nope" }, new Date()));
  assert.throws(() => computeNextRunAt({ frequency: "weekly", hour: 8, minute: 0, timezone: "UTC" }, new Date()));
  assert.throws(() => computeNextRunAt({ frequency: "monthly", hour: 8, minute: 0, timezone: "UTC" }, new Date()));
  assert.throws(() => computeNextRunAt({ frequency: "interval", hour: 8, minute: 0, timezone: "UTC" }, new Date()));
  assert.throws(() => computeNextRunAt({ frequency: "daily", hour: 24, minute: 0, timezone: "UTC" }, new Date()));
});

test("computeReportPeriodStart cubre el periodo según la frecuencia", () => {
  const to = new Date("2026-03-31T10:00:00Z");
  assert.equal(computeReportPeriodStart({ frequency: "daily" }, to).toISOString(), "2026-03-30T10:00:00.000Z");
  assert.equal(computeReportPeriodStart({ frequency: "weekly" }, to).toISOString(), "2026-03-24T10:00:00.000Z");
  assert.equal(computeReportPeriodStart({ frequency: "monthly" }, to).toISOString(), "2026-02-28T10:00:00.000Z");
  assert.equal(
    computeReportPeriodStart({ frequency: "interval", intervalDays: 3 }, to).toISOString(),
    "2026-03-28T10:00:00.000Z",
  );
});
