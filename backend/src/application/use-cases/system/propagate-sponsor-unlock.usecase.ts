// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { ValidationError } from "../../../domain/errors/domain-error";
import { logger } from "../../../infrastructure/logger";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { IFederatedInstanceRepository } from "../../ports/repositories/federated-instance-repository";
import { IInstanceIdentityRepository } from "../../ports/repositories/instance-identity-repository";
import {
  IFederationClient,
  PeerSponsorProofPayload,
  RemotePeerAddress,
} from "../../ports/services/federation-client";
import { getErrorMessage } from "../../services/get-error-message";
import { generateBase62InstanceId, verifySponsorUnlockToken } from "../../services/sponsor-unlock";

export interface BroadcastSponsorResult {
  notified: number;
  total: number;
}

/**
 * Propaga el desbloqueo del botón de patrocinio entre nodos conectados en malla (federación).
 *
 * Cada mensaje transporta la prueba Ed25519 original `{ originInstanceId, token }`, de modo
 * que todos los nodos receptores verifican la firma oficial con la clave pública embebida antes
 * de ocultarse, sin aceptar desbloqueos arbitrarios ni caer en ciclos infinitos.
 */
export class PropagateSponsorUnlockUseCase {
  constructor(
    private readonly instanceIdentity: IInstanceIdentityRepository,
    private readonly federatedInstances: Pick<IFederatedInstanceRepository, "findAllActive">,
    private readonly client: IFederationClient,
    private readonly decryptSecret: (encrypted: string, key: string) => string,
    private readonly encryptionKey: string,
    private readonly auditLog: IAuditLogRepository,
    private readonly publicKeyPem?: string,
  ) {}

  async broadcastToPeers(seenInstanceIds: string[] = []): Promise<BroadcastSponsorResult> {
    if (!this.client.notifySponsorUnlocked) {
      return { notified: 0, total: 0 };
    }

    const current = await this.instanceIdentity.findCurrent();
    if (!current || !current.sponsorButtonUnlocked || !current.sponsorProofOriginId || !current.sponsorProofToken) {
      return { notified: 0, total: 0 };
    }

    const instances = await this.federatedInstances.findAllActive();
    if (instances.length === 0) {
      return { notified: 0, total: 0 };
    }

    const nextSeen = Array.from(new Set([...seenInstanceIds, current.instanceId]));
    const payload: PeerSponsorProofPayload = {
      originInstanceId: current.sponsorProofOriginId,
      token: current.sponsorProofToken,
      seenInstanceIds: nextSeen,
    };

    let notified = 0;
    await Promise.all(
      instances.map(async (inst) => {
        try {
          const secret = this.decryptSecret(inst.remoteSecretEncrypted, this.encryptionKey);
          await this.client.notifySponsorUnlocked!({ remoteUrl: inst.remoteUrl, secret }, payload);
          notified++;
        } catch (err) {
          logger.warn(
            `[Federation] No se pudo propagar desbloqueo de patrocinio a "${inst.label}": ${getErrorMessage(err)}`,
          );
        }
      }),
    );

    return { notified, total: instances.length };
  }

  async applyIncomingProof(
    proof: PeerSponsorProofPayload,
    peerLabel: string,
  ): Promise<{ unlockedNow: boolean }> {
    const verification = verifySponsorUnlockToken(
      proof.originInstanceId,
      proof.token,
      this.publicKeyPem,
    );
    if (!verification.valid) {
      throw new ValidationError("Prueba criptográfica de patrocinio inválida");
    }

    const current = await this.instanceIdentity.getOrCreate(() => generateBase62InstanceId());
    if (current.sponsorButtonUnlocked) {
      return { unlockedNow: false };
    }

    const now = new Date();
    const updated = await this.instanceIdentity.markSponsorUnlocked({
      version: verification.version,
      fingerprint: verification.fingerprint,
      unlockedAt: now,
      proofOriginId: proof.originInstanceId,
      proofToken: proof.token.trim(),
    });

    await this.auditLog.record({
      actorId: null,
      action: "SPONSOR_BUTTON_UNLOCKED",
      targetType: "instance-identity",
      targetIds: [updated.id],
      metadata: {
        via: "federation-mesh",
        peerLabel,
        originInstanceId: proof.originInstanceId,
        version: verification.version,
        fingerprint: verification.fingerprint,
      },
    });

    // Reenviar a los demás pares de esta malla (si hay alguno), evitando bucles con seenInstanceIds.
    const incomingSeen = proof.seenInstanceIds ?? [];
    if (!incomingSeen.includes(current.instanceId)) {
      await this.broadcastToPeers(incomingSeen);
    }

    return { unlockedNow: true };
  }

  async syncWithPeer(peer: RemotePeerAddress, peerLabel: string): Promise<void> {
    if (!this.client.getSponsorProof) return;

    const current = await this.instanceIdentity.getOrCreate(() => generateBase62InstanceId());
    const remote = await this.client.getSponsorProof(peer);

    if (current.sponsorButtonUnlocked && current.sponsorProofOriginId && current.sponsorProofToken) {
      if (!remote.unlocked && this.client.notifySponsorUnlocked) {
        await this.client.notifySponsorUnlocked(peer, {
          originInstanceId: current.sponsorProofOriginId,
          token: current.sponsorProofToken,
          seenInstanceIds: [current.instanceId],
        });
      }
      return;
    }

    if (remote.unlocked && remote.originInstanceId && remote.token) {
      await this.applyIncomingProof(
        { originInstanceId: remote.originInstanceId, token: remote.token },
        peerLabel,
      );
    }
  }
}
