// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IAuthSession } from "../../../domain/entities/auth-session";

export interface CreateAuthSessionData {
  userId: string;
  currentJti: string;
  expiresAt: Date;
  userAgent: string | null;
  ip: string | null;
  /** Hash de un refresh token anterior a las sesiones: cada uno se canjea una sola vez. */
  legacyTokenHash?: string;
}

export interface IAuthSessionRepository {
  /** Devuelve null si `legacyTokenHash` ya fue canjeado. */
  create(data: CreateAuthSessionData): Promise<IAuthSession | null>;
  /** Sesión creada al canjear ese refresh token anterior a las sesiones, si sigue activa. */
  findActiveByLegacyTokenHash(legacyTokenHash: string): Promise<IAuthSession | null>;
  /** Solo sesiones no vencidas. */
  findActiveById(id: string): Promise<IAuthSession | null>;
  /**
   * Cambia el `jti` vigente solo si sigue siendo `expectedJti` (operación atómica): de dos
   * renovaciones simultáneas con el mismo token, solo una rota.
   */
  rotate(id: string, expectedJti: string, newJti: string, expiresAt: Date): Promise<IAuthSession | null>;
  delete(id: string): Promise<void>;
  deleteAllForUser(userId: string): Promise<number>;
}
