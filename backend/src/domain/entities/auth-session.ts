// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
/**
 * Sesión iniciada con login (QA-041). El refresh token lleva su id (`sid`) y el id del propio
 * token (`jti`); solo el `jti` vigente puede renovar. Cerrar sesión borra el documento, y con él
 * dejan de valer el refresh y los access tokens emitidos para la sesión.
 */
export interface IAuthSession {
  id: string;
  userId: string;
  currentJti: string;
  /** `jti` reemplazado en la última rotación; se tolera un instante (pestañas simultáneas). */
  previousJti: string | null;
  rotatedAt: Date | null;
  expiresAt: Date;
  createdAt: Date;
  lastUsedAt: Date;
  userAgent: string | null;
  ip: string | null;
}
