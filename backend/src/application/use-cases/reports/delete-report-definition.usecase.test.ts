// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { DeleteReportDefinitionUseCase } from "./delete-report-definition.usecase";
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

test("DeleteReportDefinitionUseCase elimina una definicion existente", async () => {
  let deletedId: string | null = null;
  const repo = makeRepo({
    findById: async () => makeDefinition(),
    delete: async (id) => {
      deletedId = id;
      return true;
    },
  });

  const useCase = new DeleteReportDefinitionUseCase(repo, auditLog);
  await useCase.execute("admin-1", "r1");

  assert.equal(deletedId, "r1");
});

test("DeleteReportDefinitionUseCase lanza NotFoundError si no existe", async () => {
  const repo = makeRepo({ findById: async () => null });
  const useCase = new DeleteReportDefinitionUseCase(repo, auditLog);
  await assert.rejects(() => useCase.execute("admin-1", "no-existe"), NotFoundError);
});
