// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { UpdateReportDefinitionUseCase } from "./update-report-definition.usecase";
import { IReportDefinitionRepository } from "../../ports/repositories/report-definition-repository";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { IReportDefinition } from "../../../domain/entities/report-definition";
import { NotFoundError } from "../../../domain/errors/domain-error";
import { stub } from "../../../test-support/stub";

const auditLog = stub<IAuditLogRepository>({
  record: async (data) => ({ id: "log-1", targetIds: data.targetIds ?? [], metadata: data.metadata ?? {}, createdAt: new Date(), ...data }),
  listRecent: async () => [],
  listAll: async () => [],
  deleteAll: async () => 0,
});

function makeDefinition(overrides: Partial<IReportDefinition> = {}): IReportDefinition {
  return {
    id: "r1",
    name: "Diario — Comercial",
    enabled: true,
    frequency: "daily",
    scope: [{ type: "group", value: "Comercial" }],
    hour: 8,
    minute: 0,
    timezone: "UTC",
    recipientMode: "custom_list",
    recipientEmails: ["comercial@empresa.com"],
    nextRunAt: null,
    lastSentAt: null,
    lastError: null,
    createdBy: "admin-1",
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeRepo(overrides: Partial<IReportDefinitionRepository> = {}): IReportDefinitionRepository {
  return {
    create: async () => { throw new Error("not implemented"); },
    findAll: async () => [],
    findEnabled: async () => [],
    findById: async () => null,
    update: async () => null,
    delete: async () => false,
    claimRun: async () => false,
    setNextRunAt: async () => undefined,
    markSent: async () => undefined,
    markFailed: async () => undefined,
    ...overrides,
  };
}

test("UpdateReportDefinitionUseCase edita una definicion existente", async () => {
  const definition = makeDefinition();
  const updated = { ...definition, name: "Diario — Comercial (editado)" };
  const repo = makeRepo({
    findById: async () => definition,
    update: async () => updated,
  });

  const useCase = new UpdateReportDefinitionUseCase(repo, auditLog);
  const result = await useCase.execute("admin-1", "r1", { name: "Diario — Comercial (editado)" });

  assert.equal(result.name, "Diario — Comercial (editado)");
});

test("UpdateReportDefinitionUseCase lanza NotFoundError si no existe", async () => {
  const repo = makeRepo({ findById: async () => null });
  const useCase = new UpdateReportDefinitionUseCase(repo, auditLog);
  await assert.rejects(() => useCase.execute("admin-1", "no-existe", {}), NotFoundError);
});

test("UpdateReportDefinitionUseCase recalcula nextRunAt en la zona horaria de la definicion (QA-001)", async () => {
  const definition = makeDefinition();
  let saved: Record<string, unknown> = {};
  const repo = makeRepo({
    findById: async () => definition,
    update: async (_id, data) => {
      saved = data as Record<string, unknown>;
      return { ...definition, ...data } as IReportDefinition;
    },
  });
  const clock = () => new Date("2026-12-01T09:59:00Z"); // 04:59 en Lima
  const useCase = new UpdateReportDefinitionUseCase(repo, auditLog, clock);

  await useCase.execute("admin-1", "r1", { hour: 10, minute: 30, timezone: "America/Lima" });

  assert.equal((saved.nextRunAt as Date).toISOString(), "2026-12-01T15:30:00.000Z");
});

test("UpdateReportDefinitionUseCase deja nextRunAt en null al deshabilitar", async () => {
  const definition = makeDefinition();
  let saved: Record<string, unknown> = {};
  const repo = makeRepo({
    findById: async () => definition,
    update: async (_id, data) => {
      saved = data as Record<string, unknown>;
      return { ...definition, ...data } as IReportDefinition;
    },
  });
  const useCase = new UpdateReportDefinitionUseCase(repo, auditLog);
  await useCase.execute("admin-1", "r1", { enabled: false });
  assert.equal(saved.nextRunAt, null);
});
