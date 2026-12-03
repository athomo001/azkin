// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IHeartbeat } from "../../../domain/entities/heartbeat";
import { IMonitor } from "../../../domain/entities/monitor";

/** Lo mínimo del monitor que necesita el publicador para decidir quién puede ver su heartbeat. */
export type HeartbeatAudience = Pick<IMonitor, "id" | "group">;

export interface IRealtimePublisher {
  /**
   * Emite el heartbeat a todos los Admins (pool global, sin aislamiento entre Admins — spec/03 §8)
   * y solo a los Viewers con permiso sobre ese monitor (QA-017: mismo filtro que la API REST).
   */
  publishHeartbeat(monitor: HeartbeatAudience, beat: IHeartbeat): void;
  /** Emite notificación en tiempo real de nueva instancia federada enrolada. */
  publishFederationEnrolled(userId: string, label: string): void;
  /** Avisa que hay monitores/vínculos federados nuevos o actualizados (auto-vinculación terminada,
   * o un par registró un vínculo recíproco) para que el dashboard se refresque solo, sin F5 — ver
   * AZ-050: `federation:enrolled` se dispara demasiado temprano (al enrolar, antes de que la
   * auto-vinculación en segundo plano termine), así que no alcanza para esto. */
  publishFederationLinksUpdated(userId: string): void;
}
