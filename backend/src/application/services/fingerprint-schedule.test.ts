// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { fingerprintIntervalMs, fingerprintPhaseMs, nextFingerprintRunAt } from "./fingerprint-schedule";

const HOUR = 60 * 60 * 1000;
const ids = Array.from({ length: 120 }, (_, i) => i.toString(16).padStart(24, "0"));

test("el desfase es estable y cae dentro del intervalo", () => {
  const interval = fingerprintIntervalMs(24);
  for (const id of ids) {
    const phase = fingerprintPhaseMs(id, interval);
    assert.ok(phase >= 0 && phase < interval);
    assert.equal(fingerprintPhaseMs(id, interval), phase);
  }
});

test("120 monitores en 24 h se reparten: ninguna hora se lleva más de 15", () => {
  const interval = fingerprintIntervalMs(24);
  const perHour = new Array<number>(24).fill(0);
  for (const id of ids) perHour[Math.floor(fingerprintPhaseMs(id, interval) / HOUR)]++;
  assert.ok(Math.max(...perHour) <= 15, `máximo por hora: ${Math.max(...perHour)}`);
  assert.ok(perHour.filter((n) => n > 0).length >= 20, "casi todas las horas tienen alguno");
});

test("el siguiente turno es posterior a ahora, a menos de un intervalo y en el desfase del monitor", () => {
  const interval = fingerprintIntervalMs(6);
  const now = new Date("2026-12-12T10:17:00Z");
  for (const id of ids.slice(0, 30)) {
    const next = nextFingerprintRunAt(id, interval, now).getTime();
    assert.ok(next > now.getTime() && next <= now.getTime() + interval);
    assert.equal(next % interval, fingerprintPhaseMs(id, interval));
  }
});

test("el intervalo se toma en horas enteras y nunca es cero", () => {
  assert.equal(fingerprintIntervalMs(24), 24 * HOUR);
  assert.equal(fingerprintIntervalMs(0), HOUR);
  assert.equal(fingerprintIntervalMs(2.9), 2 * HOUR);
});
