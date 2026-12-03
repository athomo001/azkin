// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IMonitorRepository } from "../../ports/repositories/monitor-repository";
import { IScheduler } from "../../ports/services/scheduler";
import { NotFoundError, ValidationError } from "../../../domain/errors/domain-error";

/** Tope del mensaje que puede mandar el sistema externo (se guarda en el heartbeat y en alertas). */
export const PUSH_MSG_MAX_LENGTH = 500;

export interface ReceivePushHeartbeatInput {
  pushToken: string;
  status?: string;
  msg?: string;
  ping?: string | number;
}

/**
 * QA-020: monitoreo pasivo (spec/04-contratos-api.md §12). Un cronjob, script de backup o sistema
 * externo llama a `GET /api/v1/push/:pushToken` cada vez que termina su tarea; si deja de llamar
 * durante más de `interval` segundos, el scheduler marca el monitor DOWN (`handlePushTimeout`).
 *
 * Antes no existía ninguna ruta que llegara a `scheduler.receivePushHeartbeat`, así que los
 * monitores push se creaban pero siempre terminaban DOWN por timeout.
 *
 * Seguridad: el endpoint es público; el `pushToken` (UUID v4 aleatorio, 122 bits) es la credencial.
 * Se busca por igualdad exacta en la BD — adivinarlo por fuerza bruta es inviable y además la ruta
 * tiene rate limit por IP y por token. Un monitor inexistente, pausado o de otro tipo responde el
 * mismo 404, sin distinguir los casos.
 */
export class ReceivePushHeartbeatUseCase {
  constructor(
    private readonly monitors: IMonitorRepository,
    private readonly scheduler: IScheduler,
  ) {}

  async execute(input: ReceivePushHeartbeatInput): Promise<void> {
    const status = (input.status ?? "up").toLowerCase();
    if (status !== "up" && status !== "down") {
      throw new ValidationError('El parámetro "status" debe ser "up" o "down"');
    }

    let ping: number | undefined;
    if (input.ping !== undefined && input.ping !== "") {
      ping = Number(input.ping);
      if (!Number.isFinite(ping) || ping < 0) {
        throw new ValidationError('El parámetro "ping" debe ser un número de milisegundos >= 0');
      }
      ping = Math.round(ping);
    }

    const msg = typeof input.msg === "string" && input.msg.trim() ? input.msg.trim().slice(0, PUSH_MSG_MAX_LENGTH) : undefined;

    const monitor = await this.monitors.findByPushToken(input.pushToken);
    if (!monitor || monitor.type !== "push" || !monitor.isActive) {
      throw new NotFoundError("Token push no encontrado o monitor inactivo");
    }

    await this.scheduler.receivePushHeartbeat(monitor.id, status, ping, msg);
  }
}
