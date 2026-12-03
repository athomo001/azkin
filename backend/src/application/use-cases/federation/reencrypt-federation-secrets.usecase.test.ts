// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import { ReencryptFederationSecretsUseCase } from "./reencrypt-federation-secrets.usecase";
import { IFederationSecretReencryptionRepository } from "../../ports/repositories/federated-instance-repository";
import { IAuditLogRepository, RecordAuditLogData } from "../../ports/repositories/audit-log-repository";
import { IFederatedInstance } from "../../../domain/entities/federated-instance";
import { ValidationError } from "../../../domain/errors/domain-error";
import { decryptPrivateKey, encryptPrivateKey } from "../../../infrastructure/security/tls-key-cipher";
import { resolveTlsEncryptionKey } from "../../../infrastructure/config/resolve-tls-encryption-key";
import { stub } from "../../../test-support/stub";

const KEY_A = crypto.randomBytes(32).toString("hex");
const KEY_B = crypto.randomBytes(32).toString("hex");

function makeInstance(id: string, label: string, encrypted: string, status: "enrolled" | "revoked" = "enrolled"): IFederatedInstance {
  return {
    id,
    label,
    remoteUrl: `https://${id}.example.com`,
    remoteSecretEncrypted: encrypted,
    status,
    createdById: "admin-1",
    createdAt: new Date(),
    revokedAt: status === "revoked" ? new Date() : null,
    lastSuccessfulSyncAt: null,
    notifiedDown: false,
  };
}

function makeDeps(initial: IFederatedInstance[]) {
  const store = initial.map((i) => ({ ...i }));
  const audits: RecordAuditLogData[] = [];
  const updates: { id: string; remoteSecretEncrypted: string }[] = [];

  const repo: IFederationSecretReencryptionRepository = {
    findAll: async () => store.map((i) => ({ ...i })),
    updateEncryptedSecret: async (id, remoteSecretEncrypted) => {
      updates.push({ id, remoteSecretEncrypted });
      const target = store.find((i) => i.id === id);
      if (target) target.remoteSecretEncrypted = remoteSecretEncrypted;
    },
  };

  const auditLog = stub<IAuditLogRepository>({
    record: async (data) => {
      audits.push(data);
      return { id: `audit-${audits.length}`, createdAt: new Date(), ...data };
    },
    listRecent: async () => [],
    listAll: async () => [],
    deleteAll: async () => 0,
  });

  const useCase = new ReencryptFederationSecretsUseCase(repo, decryptPrivateKey, encryptPrivateKey, auditLog);
  return { useCase, store, audits, updates };
}

test("QA-027: re-cifra instancias (activas y revocadas) desde clave derivada de JWT hacia AZKIN_TLS_ENCRYPTION_KEY explícita", async () => {
  const derivedOld = resolveTlsEncryptionKey(undefined, "jwt-secreto-anterior").value!;
  const explicitNew = KEY_B;

  const { useCase, store, audits } = makeDeps([
    makeInstance("inst-1", "Chile", encryptPrivateKey("secreto-chile", derivedOld), "enrolled"),
    makeInstance("inst-2", "China", encryptPrivateKey("secreto-china", derivedOld), "revoked"),
  ]);

  const result = await useCase.execute({ oldKeyHex: derivedOld, newKeyHex: explicitNew });

  assert.equal(result.total, 2);
  assert.equal(result.reencrypted, 2);
  assert.equal(result.alreadyUsingNewKey, 0);
  assert.equal(result.failed.length, 0);

  assert.equal(decryptPrivateKey(store[0].remoteSecretEncrypted, explicitNew), "secreto-chile");
  assert.equal(decryptPrivateKey(store[1].remoteSecretEncrypted, explicitNew), "secreto-china");
  assert.throws(() => decryptPrivateKey(store[0].remoteSecretEncrypted, derivedOld));

  assert.equal(audits.length, 1);
  assert.equal(audits[0].action, "FEDERATION_SECRETS_REENCRYPTED");
  assert.deepEqual(audits[0].targetIds, ["inst-1", "inst-2"]);
});

test("QA-027: el procedimiento es idempotente si una instancia ya estaba cifrada con la clave nueva", async () => {
  const { useCase, store, updates } = makeDeps([
    makeInstance("inst-1", "Chile", encryptPrivateKey("secreto-1", KEY_A)),
    makeInstance("inst-2", "Brasil", encryptPrivateKey("secreto-2", KEY_B)),
  ]);

  const result = await useCase.execute({ oldKeyHex: KEY_A, newKeyHex: KEY_B });

  assert.equal(result.reencrypted, 1);
  assert.equal(result.alreadyUsingNewKey, 1);
  assert.equal(result.failed.length, 0);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].id, "inst-1");
  assert.equal(decryptPrivateKey(store[0].remoteSecretEncrypted, KEY_B), "secreto-1");
  assert.equal(decryptPrivateKey(store[1].remoteSecretEncrypted, KEY_B), "secreto-2");
});

test("QA-027: dry-run verifica el descifrado sin escribir ni auditar", async () => {
  const original = encryptPrivateKey("secreto-intacto", KEY_A);
  const { useCase, store, updates, audits } = makeDeps([makeInstance("inst-1", "Chile", original)]);

  const result = await useCase.execute({ oldKeyHex: KEY_A, newKeyHex: KEY_B, dryRun: true });

  assert.equal(result.dryRun, true);
  assert.equal(result.reencrypted, 1);
  assert.equal(updates.length, 0);
  assert.equal(audits.length, 0);
  assert.equal(store[0].remoteSecretEncrypted, original);
});

test("QA-027: registros no descifrables se reportan en failed sin sobrescribirse", async () => {
  const unknownKey = crypto.randomBytes(32).toString("hex");
  const corruptCipher = encryptPrivateKey("secreto-perdido", unknownKey);
  const { useCase, store } = makeDeps([
    makeInstance("inst-ok", "Chile", encryptPrivateKey("secreto-ok", KEY_A)),
    makeInstance("inst-bad", "Perdida", corruptCipher),
  ]);

  const result = await useCase.execute({ oldKeyHex: KEY_A, newKeyHex: KEY_B });

  assert.equal(result.reencrypted, 1);
  assert.equal(result.failed.length, 1);
  assert.equal(result.failed[0].id, "inst-bad");
  assert.equal(store[1].remoteSecretEncrypted, corruptCipher);
});

test("QA-027: rechaza claves que no son de 64 caracteres hexadecimales", async () => {
  const { useCase } = makeDeps([]);
  await assert.rejects(() => useCase.execute({ oldKeyHex: "corta", newKeyHex: KEY_B }), ValidationError);
  await assert.rejects(() => useCase.execute({ oldKeyHex: KEY_A, newKeyHex: "corta" }), ValidationError);
});
