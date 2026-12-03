// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import net from "net";
import { TestFederatedInstanceConnectionUseCase } from "./test-federated-instance-connection.usecase";
import { IFederatedInstanceRepository } from "../../ports/repositories/federated-instance-repository";
import { IFederatedInstance } from "../../../domain/entities/federated-instance";
import { stub } from "../../../test-support/stub";

function listenOnEphemeralPort(): Promise<{ server: net.Server; port: number }> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: (server.address() as net.AddressInfo).port });
    });
  });
}

function makeInstance(overrides: Partial<IFederatedInstance> = {}): IFederatedInstance {
  return {
    id: "instance-1",
    label: "China-VPS1",
    remoteUrl: "http://127.0.0.1:1",
    remoteSecretEncrypted: "encrypted-placeholder",
    status: "enrolled",
    createdById: "admin-1",
    createdAt: new Date(),
    revokedAt: null,
    lastSuccessfulSyncAt: null,
    notifiedDown: false,
    ...overrides,
  };
}

function makeRepo(instance: IFederatedInstance | null): IFederatedInstanceRepository {
  return stub<IFederatedInstanceRepository>({
    create: async () => instance!,
    findAll: async () => (instance ? [instance] : []),
    findById: async () => instance,
    countActive: async () => (instance ? 1 : 0),
    revoke: async () => instance,
    findAllActive: async () => (instance ? [instance] : []),
    markSyncSuccess: async () => {},
    setNotifiedDown: async () => {},
  });
}

test("TestFederatedInstanceConnectionUseCase lanza NotFoundError si la instancia no existe", async () => {
  const useCase = new TestFederatedInstanceConnectionUseCase(makeRepo(null));
  await assert.rejects(() => useCase.execute("no-existe"));
});

test("TestFederatedInstanceConnectionUseCase prueba el host+puerto de la URL guardada en la instancia (reachable)", async () => {
  const { server, port } = await listenOnEphemeralPort();
  try {
    const instance = makeInstance({ remoteUrl: `http://127.0.0.1:${port}` });
    const useCase = new TestFederatedInstanceConnectionUseCase(makeRepo(instance));

    const result = await useCase.execute("instance-1");

    assert.equal(result.reachable, true);
    assert.equal(typeof result.latencyMs, "number");
  } finally {
    server.close();
  }
});

test("TestFederatedInstanceConnectionUseCase reporta no alcanzable si nadie escucha en la URL guardada", async () => {
  const { server, port } = await listenOnEphemeralPort();
  await new Promise<void>((resolve) => server.close(() => resolve()));

  const instance = makeInstance({ remoteUrl: `http://127.0.0.1:${port}` });
  const useCase = new TestFederatedInstanceConnectionUseCase(makeRepo(instance));

  const result = await useCase.execute("instance-1");

  assert.equal(result.reachable, false);
  assert.ok(result.error);
});
