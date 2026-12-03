// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Types } from "mongoose";
import {
  HeartbeatSummary,
  IHeartbeatRepository,
  RecentEventRecord,
} from "../../../../application/ports/repositories/heartbeat-repository";
import { IHeartbeat } from "../../../../domain/entities/heartbeat";
import { MonitorStatus } from "../../../../domain/value-objects/monitor-status";
import { HeartbeatModel } from "../schemas/heartbeat.schema";
import {
  AvailabilityStats,
  computeAvailabilityStats,
} from "../../../../application/services/availability-report-calculator";

const DAY_MS = 24 * 60 * 60 * 1000;



export class MongooseHeartbeatRepository implements IHeartbeatRepository {
  async save(beat: IHeartbeat): Promise<void> {
    await HeartbeatModel.create({
      timestamp: beat.timestamp,
      monitorId: new Types.ObjectId(beat.monitorId),
      status: beat.status,
      ping: beat.ping,
      msg: beat.msg,
      certExpiry: beat.certExpiry,
      certExpiryAt: beat.certExpiryAt,
      domainExpiry: beat.domainExpiry,
      isLocalNetworkDown: beat.isLocalNetworkDown ?? false,
      debug: beat.debug ?? false,
      errorCode: beat.errorCode ?? null,
    });
  }

  async findLast24h(monitorId: string): Promise<IHeartbeat[]> {
    return this.findHistory(monitorId, DAY_MS);
  }

  async findHistory(monitorId: string, durationMs: number): Promise<IHeartbeat[]> {
    if (!Types.ObjectId.isValid(monitorId)) return [];
    const safeDurationMs = Math.max(0, durationMs);
    const since = new Date(Date.now() - safeDurationMs);
    const docs = await HeartbeatModel.find({
      monitorId: new Types.ObjectId(monitorId),
      timestamp: { $gte: since },
    }).sort({ timestamp: 1 });

    return docs.map((doc) => ({
      monitorId,
      timestamp: doc.timestamp,
      status: doc.status as MonitorStatus,
      ping: doc.ping ?? null,
      msg: doc.msg ?? null,
      certExpiry: doc.certExpiry ?? null,
      certExpiryAt: doc.certExpiryAt ?? null,
      domainExpiry: doc.domainExpiry ?? null,
      isLocalNetworkDown: doc.isLocalNetworkDown ?? false,
      debug: doc.debug ?? false,
      errorCode: doc.errorCode ?? null,
    }));
  }

  async findSince(monitorId: string, since: Date | null, limit?: number): Promise<IHeartbeat[]> {
    if (!Types.ObjectId.isValid(monitorId)) return [];
    const filter: Record<string, unknown> = { monitorId: new Types.ObjectId(monitorId) };
    if (since) {
      filter.timestamp = { $gt: since };
    }
    const query = HeartbeatModel.find(filter).sort({ timestamp: 1 });
    if (limit) query.limit(limit);
    const docs = await query;

    return docs.map((doc) => ({
      monitorId,
      timestamp: doc.timestamp,
      status: doc.status as MonitorStatus,
      ping: doc.ping ?? null,
      msg: doc.msg ?? null,
      certExpiry: doc.certExpiry ?? null,
      certExpiryAt: doc.certExpiryAt ?? null,
      domainExpiry: doc.domainExpiry ?? null,
      isLocalNetworkDown: doc.isLocalNetworkDown ?? false,
      debug: doc.debug ?? false,
      errorCode: doc.errorCode ?? null,
    }));
  }

  async findHistoryForMonitors(monitorIds: string[], durationMs: number): Promise<IHeartbeat[]> {
    const objectIds = monitorIds.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));
    if (objectIds.length === 0) return [];

    const safeDurationMs = Math.max(0, durationMs);
    const since = new Date(Date.now() - safeDurationMs);
    const docs = await HeartbeatModel.find({
      monitorId: { $in: objectIds },
      timestamp: { $gte: since },
    }).sort({ timestamp: -1 });

    return docs.map((doc) => ({
      monitorId: String(doc.monitorId),
      timestamp: doc.timestamp,
      status: doc.status as MonitorStatus,
      ping: doc.ping ?? null,
      msg: doc.msg ?? null,
      certExpiry: doc.certExpiry ?? null,
      certExpiryAt: doc.certExpiryAt ?? null,
      domainExpiry: doc.domainExpiry ?? null,
      isLocalNetworkDown: doc.isLocalNetworkDown ?? false,
      debug: doc.debug ?? false,
      errorCode: doc.errorCode ?? null,
    }));
  }

  async deleteByMonitor(monitorId: string): Promise<void> {
    if (!Types.ObjectId.isValid(monitorId)) return;
    await HeartbeatModel.deleteMany({ monitorId: new Types.ObjectId(monitorId) });
  }

  async getSummaries(monitorIds: string[]): Promise<Record<string, HeartbeatSummary>> {
    const result: Record<string, HeartbeatSummary> = {};
    const since = new Date(Date.now() - DAY_MS);

    for (const id of monitorIds) {
      if (!Types.ObjectId.isValid(id)) continue;
      const mId = new Types.ObjectId(id);

      // 1. Obtener el último heartbeat absoluto de toda la historia
      const lastBeat = await HeartbeatModel.findOne({ monitorId: mId }).sort({ timestamp: -1 });

      // 2. Obtener agregados de las últimas 24h para el cálculo del uptime porcentual.
      // Los heartbeats en MAINTENANCE quedan fuera del cálculo (ni suman ni restan, AZ-040):
      // una caída planificada no debe ensuciar el uptime real del monitor. DEGRADED sí cuenta
      // en el denominador, con crédito parcial (0.5) en vez de pleno (1) o nulo (0).
      // QA-034: PENDING (fallo en período de reintento, aún no confirmado) también queda fuera:
      // antes contaba como 0 y un fallo transitorio recuperado en el reintento bajaba el uptime
      // sin que hubiera ninguna caída real. Si el reintento confirma la caída, los beats DOWN ya
      // la reflejan. Coherente con computeAvailabilityStats (informes), que nunca trató PENDING
      // como caída.
      const stats = await HeartbeatModel.aggregate([
        {
          $match: {
            monitorId: mId,
            timestamp: { $gte: since },
            status: { $nin: [MonitorStatus.MAINTENANCE, MonitorStatus.PENDING] },
            // QA-036: los beats de un monitor en modo debug no cuentan en el uptime.
            debug: { $ne: true },
          },
        },
        {
          $group: {
            _id: "$monitorId",
            total: { $sum: 1 },
            ups: {
              $sum: {
                $cond: [
                  { $eq: ["$status", MonitorStatus.UP] },
                  1,
                  { $cond: [{ $eq: ["$status", MonitorStatus.DEGRADED] }, 0.5, 0] },
                ],
              },
            },
          }
        }
      ]);

      if (lastBeat) {
        const row24 = stats[0] || { total: 0, ups: 0 };
        const isUp = lastBeat.status === MonitorStatus.UP;
        result[id] = {
          lastStatus: lastBeat.status as MonitorStatus,
          lastPing: lastBeat.ping ?? null,
          uptime24h: row24.total === 0 ? 1.0 : row24.ups / row24.total,
          lastErrorMsg: !isUp ? (lastBeat.msg ?? null) : null,
          lastCheckedAt: lastBeat.timestamp,
          certExpiry: lastBeat.certExpiry ?? null,
          certExpiryAt: lastBeat.certExpiryAt ?? null,
          domainExpiry: lastBeat.domainExpiry ?? null,
          isLocalNetworkDown: lastBeat.isLocalNetworkDown ?? false,
        };
      } else {
        result[id] = {
          lastStatus: MonitorStatus.PENDING,
          lastPing: null,
          uptime24h: null,
          lastErrorMsg: null,
          lastCheckedAt: null,
          certExpiry: null,
          certExpiryAt: null,
          domainExpiry: null,
          isLocalNetworkDown: false,
        };
      }
    }
    return result;
  }

  async findLastEventsForMonitors(monitorIds: string[], limit: number): Promise<RecentEventRecord[]> {
    const objectIds = monitorIds.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));
    if (objectIds.length === 0) return [];

    const docs = await HeartbeatModel.find({ monitorId: { $in: objectIds } })
      .sort({ timestamp: -1 })
      .limit(limit);

    return docs.map((doc) => ({
      monitorId: String(doc.monitorId),
      timestamp: doc.timestamp,
      status: doc.status,
      ping: doc.ping ?? null,
      msg: doc.msg ?? null,
      errorCode: doc.errorCode ?? null,
      debug: doc.debug ?? false,
    }));
  }

  async getAvailabilityReport(
    monitorIds: string[],
    from: Date,
    to: Date,
    maxIntervalSeconds?: number,
  ): Promise<Record<string, AvailabilityStats>> {
    const result: Record<string, AvailabilityStats> = {};

    for (const id of monitorIds) {
      if (!Types.ObjectId.isValid(id)) continue;
      const mId = new Types.ObjectId(id);

      const docs = await HeartbeatModel.find({
        monitorId: mId,
        timestamp: { $gte: from, $lt: to },
        // QA-036: los beats en modo debug no cuentan en los informes.
        debug: { $ne: true },
      })
        .sort({ timestamp: 1 })
        .select("timestamp status");

      result[id] = computeAvailabilityStats(
        docs.map((doc) => ({ timestamp: doc.timestamp, status: doc.status as MonitorStatus })),
        from,
        to,
        maxIntervalSeconds,
      );
    }

    return result;
  }
}
