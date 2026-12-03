// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import { RevokeFederatedInstanceUseCase } from "./revoke-federated-instance.usecase";
import { IFederatedInstanceRepository } from "../../ports/repositories/federated-instance-repository";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { IFederatedInstance } from "../../../domain/entities/federated-instance";
import { NotFoundError } from "../../../domain/errors/domain-error";
import { stub } from "../../../test-support/stub";

function makeInstance(overrides: Partial<IFederatedInstance> = {}): IFederatedInstance {
  return {
    id: "instance-1",
    label: "China-VPS1",
    remoteUrl: "https://china.example.com",
    remoteSecretEncrypted: "encrypted-placeholder",
    status: "revoked",
    createdById: "admin-1",
    createdAt: new Date(),
    revokedAt: new Date(),
    lastSuccessfulSyncAt: null,
    notifiedDown: false,
    ...overrides,
  };
}

test("RevokeFederatedInstanceUseCase lanza NotFoundError si la instancia no existe", async () => {
  const federatedInstances = stub<IFederatedInstanceRepository>({
    create: async () => makeInstance(),
    findAll: async () => [],
    findById: async () => null,
    countActive: async () => 0,
    revoke: async () => null,
    findAllActive: async () => [],
    markSyncSuccess: async () => undefined,
    setNotifiedDown: async () => undefined,
  });
  const auditLog = stub<IAuditLogRepository>({
    record: async (data) => ({ id: "audit-1", createdAt: new Date(), ...data }),
    listRecent: async () => [],
    listAll: async () => [],
    deleteAll: async () => 0,
  });
  const useCase = new RevokeFederatedInstanceUseCase(federatedInstances, auditLog);

  await assert.rejects(() => useCase.execute("admin-1", "no-existe"), NotFoundError);
});

test("RevokeFederatedInstanceUseCase revoca y registra auditoría", async () => {
  const auditCalls: unknown[] = [];
  const federatedInstances = stub<IFederatedInstanceRepository>({
    create: async () => makeInstance(),
    findAll: async () => [],
    findById: async (id) => makeInstance({ id }),
    countActive: async () => 0,
    revoke: async (id) => makeInstance({ id }),
    findAllActive: async () => [],
    markSyncSuccess: async () => undefined,
    setNotifiedDown: async () => undefined,
  });
  const auditLog = stub<IAuditLogRepository>({
    record: async (data) => {
      auditCalls.push(data);
      return { id: "audit-1", createdAt: new Date(), ...data };
    },
    listRecent: async () => [],
    listAll: async () => [],
    deleteAll: async () => 0,
  });
  const useCase = new RevokeFederatedInstanceUseCase(federatedInstances, auditLog);

  const result = await useCase.execute("admin-1", "instance-1");

  assert.equal(result.status, "revoked");
  assert.equal(auditCalls.length, 1);
});
