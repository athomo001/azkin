// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IFederationSecretReencryptionRepository } from "../../ports/repositories/federated-instance-repository";
import { IAuditLogRepository } from "../../ports/repositories/audit-log-repository";
import { ValidationError } from "../../../domain/errors/domain-error";

const HEX_64_REGEX = /^[0-9a-fA-F]{64}$/;

export interface ReencryptFederationSecretsInput {
  oldKeyHex: string;
  newKeyHex: string;
  dryRun?: boolean;
  actor?: string;
}

export interface ReencryptFederationFailure {
  id: string;
  label: string;
  reason: string;
}

export interface ReencryptFederationSecretsResult {
  total: number;
  reencrypted: number;
  alreadyUsingNewKey: number;
  failed: ReencryptFederationFailure[];
  dryRun: boolean;
}

/**
 * QA-027: re-cifra en reposo los secretos compartidos de las instancias federadas al fijar una
 * `AZKIN_TLS_ENCRYPTION_KEY` independiente, rotarla o rotar `AZKIN_JWT_SECRET` (cuando antes
 * se derivaba de él). Idempotente: si un registro ya se descifra con la clave nueva, no lo falla.
 */
export class ReencryptFederationSecretsUseCase {
  constructor(
    private readonly federatedInstances: IFederationSecretReencryptionRepository,
    private readonly decryptSecret: (encrypted: string, keyHex: string) => string,
    private readonly encryptSecret: (plaintext: string, keyHex: string) => string,
    private readonly auditLog?: IAuditLogRepository,
  ) {}

  async execute(input: ReencryptFederationSecretsInput): Promise<ReencryptFederationSecretsResult> {
    if (!HEX_64_REGEX.test(input.oldKeyHex)) {
      throw new ValidationError("La clave de cifrado anterior debe tener 64 caracteres hexadecimales (32 bytes)");
    }
    if (!HEX_64_REGEX.test(input.newKeyHex)) {
      throw new ValidationError("La clave de cifrado nueva debe tener 64 caracteres hexadecimales (32 bytes)");
    }

    const dryRun = Boolean(input.dryRun);
    const sameKey = input.oldKeyHex.toLowerCase() === input.newKeyHex.toLowerCase();
    const instances = await this.federatedInstances.findAll();

    let reencrypted = 0;
    let alreadyUsingNewKey = 0;
    const failed: ReencryptFederationFailure[] = [];
    const reencryptedIds: string[] = [];

    for (const instance of instances) {
      if (sameKey) {
        if (this.canDecrypt(instance.remoteSecretEncrypted, input.newKeyHex)) {
          alreadyUsingNewKey++;
        } else {
          failed.push({
            id: instance.id,
            label: instance.label,
            reason: "No se pudo descifrar con la clave indicada",
          });
        }
        continue;
      }

      const plaintext = this.tryDecrypt(instance.remoteSecretEncrypted, input.oldKeyHex);
      if (plaintext !== null) {
        const nextEncrypted = this.encryptSecret(plaintext, input.newKeyHex);
        if (!dryRun) {
          await this.federatedInstances.updateEncryptedSecret(instance.id, nextEncrypted);
        }
        reencrypted++;
        reencryptedIds.push(instance.id);
        continue;
      }

      if (this.canDecrypt(instance.remoteSecretEncrypted, input.newKeyHex)) {
        alreadyUsingNewKey++;
        continue;
      }

      failed.push({
        id: instance.id,
        label: instance.label,
        reason: "No se pudo descifrar con la clave anterior ni con la nueva",
      });
    }

    if (!dryRun && reencrypted > 0 && this.auditLog) {
      await this.auditLog.record({
        actorId: null,
        action: "FEDERATION_SECRETS_REENCRYPTED",
        targetType: "federation",
        targetIds: reencryptedIds,
        metadata: {
          source: input.actor ?? "cli",
          total: instances.length,
          reencrypted,
          alreadyUsingNewKey,
          failedCount: failed.length,
        },
      });
    }

    return {
      total: instances.length,
      reencrypted,
      alreadyUsingNewKey,
      failed,
      dryRun,
    };
  }

  private tryDecrypt(encrypted: string, keyHex: string): string | null {
    try {
      return this.decryptSecret(encrypted, keyHex);
    } catch {
      return null;
    }
  }

  private canDecrypt(encrypted: string, keyHex: string): boolean {
    return this.tryDecrypt(encrypted, keyHex) !== null;
  }
}
