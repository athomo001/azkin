// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import {
  INSTANCE_ID_REGEX,
  generateBase62InstanceId,
  verifySponsorUnlockToken,
} from "./sponsor-unlock";
import {
  UNLOCK_LOCKOUT_THRESHOLD,
  UNLOCK_LONG_LOCKOUT_MS,
  UNLOCK_RETRY_COOLDOWN_MS,
  UnlockSponsorButtonUseCase,
} from "../use-cases/system/unlock-sponsor-button.usecase";
import { GetSponsorStatusUseCase } from "../use-cases/system/get-sponsor-status.usecase";
import { PropagateSponsorUnlockUseCase } from "../use-cases/system/propagate-sponsor-unlock.usecase";
import {
  IFederationClient,
  PeerSponsorProofPayload,
  RemotePeerAddress,
} from "../ports/services/federation-client";
import {
  IInstanceIdentityRepository,
  RecordFailedUnlockData,
  UnlockSponsorData,
} from "../ports/repositories/instance-identity-repository";
import { IInstanceIdentity } from "../../domain/entities/instance-identity";
import { IAuditLogRepository } from "../ports/repositories/audit-log-repository";
import { IAuditLog } from "../../domain/entities/audit-log";

// Vector real emitido con `D:\Proyectos\sponsor-unlocker` (Python `cryptography` Ed25519)
const PYTHON_VECTOR_ID = "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0U1v2W3x4Y5z6a7B8c9D0e1F2";
const PYTHON_VECTOR_TOKEN =
  "AZK1.LShE7ku3bo2UT1fmCIsc81Ursm7nfs91KzDCMomKhxAoBEKvJT2dfh_Y0EiAwS-ISbEe0ogO0xgTvgmGPkFXBg";

class InMemoryIdentityRepo implements IInstanceIdentityRepository {
  private doc: IInstanceIdentity | null = null;

  constructor(seedId?: string) {
    if (seedId) {
      this.doc = {
        id: "000000000000000000000006",
        instanceId: seedId,
        sponsorButtonUnlocked: false,
        sponsorUnlockedAt: null,
        sponsorUnlockVersion: null,
        sponsorUnlockFingerprint: null,
        sponsorProofOriginId: null,
        sponsorProofToken: null,
        unlockFailedAttempts: 0,
        unlockLockedUntil: null,
        lastUnlockAttemptAt: null,
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:00:00Z"),
      };
    }
  }

  async getOrCreate(generateId: () => string): Promise<IInstanceIdentity> {
    if (!this.doc) {
      this.doc = {
        id: "000000000000000000000006",
        instanceId: generateId(),
        sponsorButtonUnlocked: false,
        sponsorUnlockedAt: null,
        sponsorUnlockVersion: null,
        sponsorUnlockFingerprint: null,
        sponsorProofOriginId: null,
        sponsorProofToken: null,
        unlockFailedAttempts: 0,
        unlockLockedUntil: null,
        lastUnlockAttemptAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
    }
    return this.doc;
  }

  async findCurrent(): Promise<IInstanceIdentity | null> {
    return this.doc;
  }

  async markSponsorUnlocked(data: UnlockSponsorData): Promise<IInstanceIdentity> {
    if (!this.doc) throw new Error("No identity");
    this.doc = {
      ...this.doc,
      sponsorButtonUnlocked: true,
      sponsorUnlockedAt: data.unlockedAt,
      sponsorUnlockVersion: data.version,
      sponsorUnlockFingerprint: data.fingerprint,
      sponsorProofOriginId: data.proofOriginId,
      sponsorProofToken: data.proofToken,
      unlockFailedAttempts: 0,
      unlockLockedUntil: null,
      updatedAt: data.unlockedAt,
    };
    return this.doc;
  }

  async recordFailedUnlockAttempt(data: RecordFailedUnlockData): Promise<IInstanceIdentity> {
    if (!this.doc) throw new Error("No identity");
    this.doc = {
      ...this.doc,
      unlockFailedAttempts: data.failedAttempts,
      unlockLockedUntil: data.lockedUntil,
      lastUnlockAttemptAt: data.attemptedAt,
      updatedAt: data.attemptedAt,
    };
    return this.doc;
  }
}

class InMemoryAuditRepo implements IAuditLogRepository {
  readonly records: Array<{ actorId: string | null; action: string; targetType: string; metadata?: Record<string, unknown> }> = [];

  async record(entry: {
    actorId: string | null;
    action: string;
    targetType: string;
    targetIds?: string[];
    metadata?: Record<string, unknown>;
  }): Promise<IAuditLog> {
    this.records.push(entry);
    return { id: "1", createdAt: new Date(), ...entry };
  }

  async listRecent(): Promise<IAuditLog[]> {
    return [];
  }

  async listAll(): Promise<IAuditLog[]> {
    return [];
  }

  async deleteOlderThan(): Promise<number> {
    return 0;
  }

  async deleteAll(): Promise<number> {
    const n = this.records.length;
    this.records.length = 0;
    return n;
  }
}

describe("sponsor-unlock", () => {
  it("genera IDs alfanuméricos de exactamente 64 caracteres ([0-9A-Za-z])", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const id = generateBase62InstanceId();
      assert.equal(id.length, 64);
      assert.match(id, INSTANCE_ID_REGEX);
      seen.add(id);
    }
    assert.equal(seen.size, 20);
  });

  it("verifica un token real emitido por el CLI Python Ed25519 contra Node crypto", () => {
    const ok = verifySponsorUnlockToken(PYTHON_VECTOR_ID, PYTHON_VECTOR_TOKEN);
    assert.equal(ok.valid, true);
    assert.equal(ok.version, "AZK1");
    assert.equal(ok.fingerprint.length, 16);
  });

  it("rechaza tokens manipulados, con bits no canónicos o de otro instanceId", () => {
    const wrongId = "Z" + PYTHON_VECTOR_ID.slice(1);
    assert.equal(verifySponsorUnlockToken(wrongId, PYTHON_VECTOR_TOKEN).valid, false);

    assert.equal(verifySponsorUnlockToken(PYTHON_VECTOR_ID, "AZK2." + PYTHON_VECTOR_TOKEN.split(".")[1]).valid, false);

    // Manipular cuerpo de firma
    const parts = PYTHON_VECTOR_TOKEN.split(".");
    const flippedBody = parts[0] + "." + (parts[1][0] === "A" ? "B" : "A") + parts[1].slice(1);
    assert.equal(verifySponsorUnlockToken(PYTHON_VECTOR_ID, flippedBody).valid, false);

    // Manipular bits de padding en el último carácter (base64url no canónico)
    const last = parts[1].slice(-1);
    const flippedTail = parts[0] + "." + parts[1].slice(0, -1) + (last === "Z" ? "Y" : "Z");
    assert.equal(verifySponsorUnlockToken(PYTHON_VECTOR_ID, flippedTail).valid, false);

    // Rechaza firmas creadas por un par de llaves distinto
    const otherKeys = crypto.generateKeyPairSync("ed25519");
    const forgedSig = crypto.sign(null, Buffer.from(`azkin:${PYTHON_VECTOR_ID}`, "utf8"), otherKeys.privateKey);
    assert.equal(verifySponsorUnlockToken(PYTHON_VECTOR_ID, `AZK1.${forgedSig.toString("base64url")}`).valid, false);
  });

  it("desbloquea el botón de forma idempotente y audita SPONSOR_BUTTON_UNLOCKED", async () => {
    const repo = new InMemoryIdentityRepo(PYTHON_VECTOR_ID);
    const audit = new InMemoryAuditRepo();
    const useCase = new UnlockSponsorButtonUseCase(repo, audit);

    const first = await useCase.execute(PYTHON_VECTOR_TOKEN);
    assert.equal(first.alreadyUnlocked, false);
    assert.equal(audit.records.length, 1);
    assert.equal(audit.records[0].action, "SPONSOR_BUTTON_UNLOCKED");

    const second = await useCase.execute(PYTHON_VECTOR_TOKEN);
    assert.equal(second.alreadyUnlocked, true);
    assert.equal(audit.records.length, 1);

    await assert.rejects(
      () => new UnlockSponsorButtonUseCase(new InMemoryIdentityRepo(), audit).execute(PYTHON_VECTOR_TOKEN),
      /Token inválido/,
    );
  });

  it("aplica cooldown de 1 minuto por fallo y bloqueo de 2 días al 4.º fallo consecutivo", async () => {
    let nowMs = Date.parse("2026-12-01T12:00:00.000Z");
    const repo = new InMemoryIdentityRepo(PYTHON_VECTOR_ID);
    const audit = new InMemoryAuditRepo();
    const useCase = new UnlockSponsorButtonUseCase(repo, audit, undefined, () => new Date(nowMs));

    // Fallos 1, 2 y 3 -> espera de 1 minuto
    for (let strike = 1; strike < UNLOCK_LOCKOUT_THRESHOLD; strike++) {
      await assert.rejects(() => useCase.execute("AZK1.invalido"), /Espera 1 minuto/);
      const state = await repo.findCurrent();
      assert.equal(state?.unlockFailedAttempts, strike);
      assert.equal(state?.unlockLockedUntil?.getTime(), nowMs + UNLOCK_RETRY_COOLDOWN_MS);

      // Reintentar antes del minuto rechaza incluso con el token correcto (sin gastar ni verificar)
      nowMs += 30_000;
      await assert.rejects(() => useCase.execute(PYTHON_VECTOR_TOKEN), /Demasiados intentos fallidos/);

      nowMs += 30_001; // ya pasó 1 minuto
    }

    // Fallo 4 -> espera de 2 días para reintentar el desbloqueo (la app nunca se bloquea)
    await assert.rejects(() => useCase.execute("AZK1.invalido"), /Espera 2 días/i);
    const lockedState = await repo.findCurrent();
    assert.equal(lockedState?.unlockFailedAttempts, UNLOCK_LOCKOUT_THRESHOLD);
    assert.equal(lockedState?.unlockLockedUntil?.getTime(), nowMs + UNLOCK_LONG_LOCKOUT_MS);

    // A las 24 horas sigue bloqueado incluso con el token bueno
    nowMs += 24 * 60 * 60 * 1000;
    await assert.rejects(() => useCase.execute(PYTHON_VECTOR_TOKEN), /Demasiados intentos fallidos/);

    // Tras cumplir los 2 días, el token válido desbloquea y resetea el contador
    nowMs += 24 * 60 * 60 * 1000 + 1;
    const unlocked = await useCase.execute(PYTHON_VECTOR_TOKEN);
    assert.equal(unlocked.alreadyUnlocked, false);
    const finalState = await repo.findCurrent();
    assert.equal(finalState?.unlockFailedAttempts, 0);
    assert.equal(finalState?.unlockLockedUntil, null);

    const statusUseCase = new GetSponsorStatusUseCase(repo);
    assert.deepEqual(await statusUseCase.execute(), { visible: false, failedAttempts: 0 });
  });

  it("reporta failedAttempts en sponsor-status mientras sigue bloqueado y vuelve a 0 en instancia nueva", async () => {
    const nowMs = Date.parse("2026-12-01T12:00:00.000Z");
    const repo = new InMemoryIdentityRepo(PYTHON_VECTOR_ID);
    const audit = new InMemoryAuditRepo();
    const statusUseCase = new GetSponsorStatusUseCase(repo);
    const unlockUseCase = new UnlockSponsorButtonUseCase(repo, audit, undefined, () => new Date(nowMs));

    assert.deepEqual(await statusUseCase.execute(), { visible: true, failedAttempts: 0 });

    await assert.rejects(() => unlockUseCase.execute("AZK1.invalido"), /Espera 1 minuto/);
    assert.deepEqual(await statusUseCase.execute(), { visible: true, failedAttempts: 1 });

    // Instancia nueva desde 0 (BD recreada): vuelve a estado normal
    const freshStatus = await new GetSponsorStatusUseCase(new InMemoryIdentityRepo()).execute();
    assert.equal(freshStatus.visible, true);
    assert.equal(freshStatus.failedAttempts, 0);
  });

  it("propaga el desbloqueo por la malla de nodos federados verificando la firma Ed25519", async () => {
    const nodeAId = PYTHON_VECTOR_ID;
    const nodeBId = "B".repeat(64);
    const repoA = new InMemoryIdentityRepo(nodeAId);
    const repoB = new InMemoryIdentityRepo(nodeBId);
    const auditA = new InMemoryAuditRepo();
    const auditB = new InMemoryAuditRepo();

    const pushedPayloads: Array<{ remoteUrl: string; proof: PeerSponsorProofPayload }> = [];

    const clientB: IFederationClient = {
      requestEnrollment: async () => {},
      listRemoteMonitors: async () => [],
      syncHeartbeats: async () => [],
      notifyRevocation: async () => {},
      notifyDeletion: async () => {},
      registerPeerLink: async () => {},
      notifySponsorUnlocked: async () => {},
    };

    const propagateB = new PropagateSponsorUnlockUseCase(
      repoB,
      { findAllActive: async () => [] },
      clientB,
      (s) => s,
      "",
      auditB,
    );

    const clientA: IFederationClient = {
      ...clientB,
      notifySponsorUnlocked: async (peer: RemotePeerAddress, proof: PeerSponsorProofPayload) => {
        pushedPayloads.push({ remoteUrl: peer.remoteUrl, proof });
        await propagateB.applyIncomingProof(proof, "Nodo A");
      },
      getSponsorProof: async () => {
        const b = await repoB.findCurrent();
        return b?.sponsorButtonUnlocked
          ? { unlocked: true, originInstanceId: b.sponsorProofOriginId, token: b.sponsorProofToken }
          : { unlocked: false };
      },
    };

    const peerRepoA = {
      findAllActive: async () => [
        {
          id: "peer-b",
          label: "Nodo B",
          remoteUrl: "https://nodo-b.local",
          remoteSecretEncrypted: "secret-b",
          status: "enrolled" as const,
          lastSuccessfulSyncAt: null,
          revokedAt: null,
          notifiedDown: false,
          createdById: "admin-1",
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    };

    const propagateA = new PropagateSponsorUnlockUseCase(
      repoA,
      peerRepoA,
      clientA,
      (s) => s,
      "",
      auditA,
    );

    // 1. Nodo A se desbloquea y propaga inmediatamente a Nodo B
    await new UnlockSponsorButtonUseCase(repoA, auditA).execute(PYTHON_VECTOR_TOKEN);
    const res = await propagateA.broadcastToPeers();
    assert.deepEqual(res, { notified: 1, total: 1 });
    assert.equal(pushedPayloads.length, 1);

    const statusB = await new GetSponsorStatusUseCase(repoB).execute();
    assert.deepEqual(statusB, { visible: false, failedAttempts: 0 });

    // 2. Un nodo nuevo o desconectado antes (Nodo C) converge automáticamente al sincronizar con A o B
    const repoC = new InMemoryIdentityRepo("C".repeat(64));
    const propagateC = new PropagateSponsorUnlockUseCase(
      repoC,
      { findAllActive: async () => [] },
      clientA,
      (s) => s,
      "",
      new InMemoryAuditRepo(),
    );
    await propagateC.syncWithPeer({ remoteUrl: "https://nodo-b.local", secret: "sec" }, "Nodo B");
    assert.deepEqual(await new GetSponsorStatusUseCase(repoC).execute(), { visible: false, failedAttempts: 0 });

    // 3. Rechaza pruebas falsificadas incluso viniendo de un peer
    await assert.rejects(
      () =>
        propagateB.applyIncomingProof(
          { originInstanceId: nodeBId, token: "AZK1.falso" },
          "Peer Comprometido",
        ),
      /Prueba criptográfica de patrocinio inválida/,
    );
  });
});
