// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
/**
 * Identidad persistente única de esta instalación de Azkin y estado de visibilidad
 * del aviso de patrocinio. Vive solo en la base de esta instancia (no se incluye en backups
 * ni se sobreescribe al importar respaldos de otra instancia).
 */
export interface IInstanceIdentity {
  id: string;
  instanceId: string;
  sponsorButtonUnlocked: boolean;
  sponsorUnlockedAt: Date | null;
  sponsorUnlockVersion: string | null;
  sponsorUnlockFingerprint: string | null;
  /** Prueba Ed25519 verificable para propagar el desbloqueo a pares federados en malla. */
  sponsorProofOriginId: string | null;
  sponsorProofToken: string | null;
  unlockFailedAttempts: number;
  unlockLockedUntil: Date | null;
  lastUnlockAttemptAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
