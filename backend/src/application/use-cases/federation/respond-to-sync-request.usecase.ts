// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IHeartbeatRepository } from "../../ports/repositories/heartbeat-repository";
import { SyncedHeartbeat } from "../../ports/services/federation-client";

/**
 * Lado que **responde** a `GET /federation/sync` en el listener mTLS (AZ-049, slice 2): el
 * `monitorId` recibido es un id de monitor LOCAL de esta instancia (desde la perspectiva del
 * peer que pregunta, es su "remoteMonitorId"). Responde a cualquier par ya enrolado, sin ACL
 * granular adicional (ver modelo de confianza en ISSUES.md AZ-049).
 */
/**
 * Máximo de latidos por respuesta. El par guarda el último timestamp recibido y en el siguiente
 * sondeo pide desde ahí, así que el historial largo llega en tandas sin respuestas gigantes.
 */
export const FEDERATION_SYNC_BATCH_SIZE = 5_000;

export class RespondToSyncRequestUseCase {
  constructor(private readonly heartbeats: IHeartbeatRepository) {}

  async execute(localMonitorId: string, since: Date | null): Promise<SyncedHeartbeat[]> {
    const records = await this.heartbeats.findSince(localMonitorId, since, FEDERATION_SYNC_BATCH_SIZE);
    return records.map((r) => ({
      timestamp: r.timestamp.toISOString(),
      status: r.status,
      ping: r.ping,
    }));
  }
}
