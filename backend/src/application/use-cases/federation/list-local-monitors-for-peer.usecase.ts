import { IMonitorRepository } from "../../ports/repositories/monitor-repository";
import { RemoteMonitorSummary } from "../../ports/services/federation-client";
import { IHeartbeatRepository } from "../../ports/repositories/heartbeat-repository";

/**
 * Lado que **responde** a `GET /federation/peer/monitors`: cualquier instancia ya enrolada
 * (validada por `makeVerifyPeerSecret` antes de llegar aquí) puede explorar el catálogo de monitores
 * locales — mismo nivel de confianza "todo o nada" del enrollment, sin una ACL granular por
 * monitor (ver docs/ARCHITECTURE.md §14).
 */
export class ListLocalMonitorsForPeerUseCase {
  constructor(
    private readonly monitors: IMonitorRepository,
    private readonly heartbeats?: IHeartbeatRepository,
  ) {}

  async execute(): Promise<RemoteMonitorSummary[]> {
    const monitors = await this.monitors.findAll();
    const ids = monitors.map((m) => m.id);
    const summaries = this.heartbeats ? await this.heartbeats.getSummaries(ids) : {};

    return monitors.map((m) => {
      const summary = summaries[m.id];
      return {
        id: m.id,
        name: m.name,
        type: m.type,
        target: m.target,
        port: m.port ?? null,
        lastStatus: summary?.lastStatus ?? null,
        lastPing: summary?.lastPing ?? null,
      };
    });
  }
}
