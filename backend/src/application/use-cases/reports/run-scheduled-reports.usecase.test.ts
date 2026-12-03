// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { RunScheduledReportsUseCase } from "./run-scheduled-reports.usecase";
import { SendReportEmailUseCase } from "./send-report-email.usecase";
import { IReportDefinitionRepository } from "../../ports/repositories/report-definition-repository";
import { IReportDefinition } from "../../../domain/entities/report-definition";

function makeDefinition(overrides: Partial<IReportDefinition> = {}): IReportDefinition {
  return {
    id: "r1",
    name: "Diario — Comercial",
    enabled: true,
    frequency: "daily",
    scope: [{ type: "all" }],
    hour: 8,
    minute: 0,
    timezone: "UTC",
    recipientMode: "default_alert_email",
    recipientEmails: [],
    nextRunAt: null,
    lastSentAt: null,
    lastError: null,
    createdBy: "admin-1",
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

interface RepoSpy {
  repo: IReportDefinitionRepository;
  nextRunAt: Map<string, Date | null>;
  failures: Map<string, string>;
}

/** Repo en memoria con semántica real de `claimRun` (compara-y-reemplaza). */
function makeRepo(definitions: IReportDefinition[]): RepoSpy {
  const nextRunAt = new Map<string, Date | null>(definitions.map((d) => [d.id, d.nextRunAt]));
  const failures = new Map<string, string>();
  const repo: IReportDefinitionRepository = {
    create: async () => { throw new Error("not implemented"); },
    findAll: async () => definitions,
    findEnabled: async () =>
      definitions.filter((d) => d.enabled).map((d) => ({ ...d, nextRunAt: nextRunAt.get(d.id) ?? null })),
    findById: async () => null,
    update: async () => null,
    delete: async () => false,
    claimRun: async (id, expected, next) => {
      if (nextRunAt.get(id)?.getTime() !== expected.getTime()) return false;
      nextRunAt.set(id, next);
      return true;
    },
    setNextRunAt: async (id, next) => { nextRunAt.set(id, next); },
    markSent: async () => undefined,
    markFailed: async (id, error) => { failures.set(id, error); },
  };
  return { repo, nextRunAt, failures };
}

function makeSender(execute: SendReportEmailUseCase["execute"]): SendReportEmailUseCase {
  return { execute } as unknown as SendReportEmailUseCase;
}

const neverCalled = makeSender(async () => { throw new Error("no debería llamarse"); });

test("envia cuando nextRunAt ya vencio y reprograma al dia siguiente", async () => {
  const now = new Date("2026-12-01T08:00:30Z");
  const { repo, nextRunAt } = makeRepo([makeDefinition({ nextRunAt: new Date("2026-12-01T08:00:00Z") })]);
  const sent: string[] = [];
  const results = await new RunScheduledReportsUseCase(repo, makeSender(async (d) => { sent.push(d.id); })).execute(now);

  assert.deepEqual(sent, ["r1"]);
  assert.equal(results[0]?.success, true);
  assert.equal(nextRunAt.get("r1")?.toISOString(), "2026-12-02T08:00:00.000Z");
});

test("no envia si nextRunAt es futuro", async () => {
  const now = new Date("2026-12-01T07:59:00Z");
  const { repo } = makeRepo([makeDefinition({ nextRunAt: new Date("2026-12-01T08:00:00Z") })]);
  const results = await new RunScheduledReportsUseCase(repo, neverCalled).execute(now);
  assert.deepEqual(results, []);
});

test("bug 5 am: un informe de las 10:00 en Lima no se dispara a las 10:00 UTC", async () => {
  // Definicion heredada sin nextRunAt: el primer tick solo la programa.
  const { repo, nextRunAt } = makeRepo([makeDefinition({ hour: 10, timezone: "America/Lima" })]);
  const useCase = new RunScheduledReportsUseCase(repo, neverCalled);

  await useCase.execute(new Date("2026-12-01T09:59:00Z"));
  assert.equal(nextRunAt.get("r1")?.toISOString(), "2026-12-01T15:00:00.000Z");

  // A las 10:00 UTC (05:00 en Lima) no se envia nada.
  const results = await useCase.execute(new Date("2026-12-01T10:00:00Z"));
  assert.deepEqual(results, []);
});

test("definicion heredada sin nextRunAt: se programa pero no se envia en ese tick", async () => {
  const { repo, nextRunAt } = makeRepo([makeDefinition({ hour: 8 })]);
  const results = await new RunScheduledReportsUseCase(repo, neverCalled).execute(new Date("2026-12-01T08:00:00Z"));
  assert.deepEqual(results, []);
  assert.equal(nextRunAt.get("r1")?.toISOString(), "2026-12-02T08:00:00.000Z");
});

test("no envia dos veces aunque corran dos ticks sobre el mismo estado", async () => {
  const now = new Date("2026-12-01T08:00:30Z");
  const def = makeDefinition({ nextRunAt: new Date("2026-12-01T08:00:00Z") });
  const { repo } = makeRepo([def]);
  // Simula una segunda replica que leyo el mismo nextRunAt antes del claim.
  const staleRepo: IReportDefinitionRepository = { ...repo, findEnabled: async () => [def] };
  let count = 0;
  const sender = makeSender(async () => { count++; });

  await new RunScheduledReportsUseCase(repo, sender).execute(now);
  await new RunScheduledReportsUseCase(staleRepo, sender).execute(now);

  assert.equal(count, 1);
});

test("no envia a una hora rara si el backend estuvo caido: reprograma", async () => {
  // Programado 08:00, el backend vuelve a las 13:00.
  const now = new Date("2026-12-01T13:00:00Z");
  const { repo, nextRunAt } = makeRepo([makeDefinition({ nextRunAt: new Date("2026-12-01T08:00:00Z") })]);
  const results = await new RunScheduledReportsUseCase(repo, neverCalled).execute(now);

  assert.equal(results[0]?.skipped, true);
  assert.equal(nextRunAt.get("r1")?.toISOString(), "2026-12-02T08:00:00.000Z");
});

test("un fallo de SMTP no provoca reintentos en cada tick y queda registrado", async () => {
  const { repo, nextRunAt, failures } = makeRepo([makeDefinition({ nextRunAt: new Date("2026-12-01T08:00:00Z") })]);
  let attempts = 0;
  const sender = makeSender(async () => { attempts++; throw new Error("SMTP caído"); });
  const useCase = new RunScheduledReportsUseCase(repo, sender);

  await useCase.execute(new Date("2026-12-01T08:00:10Z"));
  await useCase.execute(new Date("2026-12-01T08:01:10Z"));
  await useCase.execute(new Date("2026-12-01T08:02:10Z"));

  assert.equal(attempts, 1);
  assert.equal(failures.get("r1"), "SMTP caído");
  assert.equal(nextRunAt.get("r1")?.toISOString(), "2026-12-02T08:00:00.000Z");
});

test("no detiene el resto si una definicion falla", async () => {
  const due = new Date("2026-12-01T08:00:00Z");
  const { repo } = makeRepo([
    makeDefinition({ id: "r-fail", nextRunAt: due }),
    makeDefinition({ id: "r-ok", nextRunAt: due }),
  ]);
  const sent: string[] = [];
  const sender = makeSender(async (d) => {
    if (d.id === "r-fail") throw new Error("SMTP caído");
    sent.push(d.id);
  });
  const results = await new RunScheduledReportsUseCase(repo, sender).execute(new Date("2026-12-01T08:00:30Z"));

  assert.deepEqual(sent, ["r-ok"]);
  assert.equal(results.find((r) => r.definitionId === "r-fail")?.success, false);
  assert.equal(results.find((r) => r.definitionId === "r-ok")?.success, true);
});

test("semanal: reprograma 7 dias despues tras enviar", async () => {
  // 2026-12-07 es lunes.
  const { repo, nextRunAt } = makeRepo([
    makeDefinition({ frequency: "weekly", dayOfWeek: 1, nextRunAt: new Date("2026-12-07T08:00:00Z") }),
  ]);
  await new RunScheduledReportsUseCase(repo, makeSender(async () => undefined)).execute(new Date("2026-12-07T08:00:20Z"));
  assert.equal(nextRunAt.get("r1")?.toISOString(), "2026-12-14T08:00:00.000Z");
});

test("ignora definiciones deshabilitadas", async () => {
  const { repo, nextRunAt } = makeRepo([
    makeDefinition({ enabled: false, nextRunAt: new Date("2026-12-01T08:00:00Z") }),
  ]);
  const results = await new RunScheduledReportsUseCase(repo, neverCalled).execute(new Date("2026-12-01T08:00:30Z"));
  assert.deepEqual(results, []);
  assert.equal(nextRunAt.get("r1")?.toISOString(), "2026-12-01T08:00:00.000Z", "no se reprograma ni se envía");
});
