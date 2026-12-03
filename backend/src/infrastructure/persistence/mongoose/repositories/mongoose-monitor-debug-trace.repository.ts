// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { HydratedDocument, Types } from "mongoose";
import {
  DEBUG_TRACE_MAX_PER_MONITOR,
  DebugTraceRange,
  IMonitorDebugTraceRepository,
  ListDebugTracesQuery,
} from "../../../../application/ports/repositories/monitor-debug-trace-repository";
import { IMonitorDebugTrace } from "../../../../domain/entities/monitor-debug-trace";
import { MonitorDebugTraceDoc, MonitorDebugTraceModel } from "../schemas/monitor-debug-trace.schema";

/** Cada cuántas trazas guardadas de un monitor se revisa el tope por monitor. */
const CAP_CHECK_EVERY = 200;

export class MongooseMonitorDebugTraceRepository implements IMonitorDebugTraceRepository {
  private readonly savesSinceCapCheck = new Map<string, number>();

  constructor(private readonly maxPerMonitor = DEBUG_TRACE_MAX_PER_MONITOR) {}

  async save(trace: IMonitorDebugTrace): Promise<void> {
    if (!Types.ObjectId.isValid(trace.monitorId)) return;
    await MonitorDebugTraceModel.create({
      monitorId: new Types.ObjectId(trace.monitorId),
      timestamp: trace.timestamp,
      trigger: trace.trigger,
      durationMs: trace.durationMs,
      context: trace.context,
      result: trace.result,
      network: trace.network,
      decision: trace.decision,
      alert: trace.alert,
    });
    const saves = (this.savesSinceCapCheck.get(trace.monitorId) ?? 0) + 1;
    if (saves >= CAP_CHECK_EVERY) {
      this.savesSinceCapCheck.set(trace.monitorId, 0);
      await this.enforceCap(trace.monitorId);
    } else {
      this.savesSinceCapCheck.set(trace.monitorId, saves);
    }
  }

  async list(monitorId: string, query: ListDebugTracesQuery): Promise<IMonitorDebugTrace[]> {
    if (!Types.ObjectId.isValid(monitorId)) return [];
    const filter = this.filter(monitorId, query);
    if (query.before) {
      const ts = (filter.timestamp as Record<string, Date> | undefined) ?? {};
      filter.timestamp = { ...ts, $lt: query.before };
    }
    const docs = await MonitorDebugTraceModel.find(filter).sort({ timestamp: -1 }).limit(query.limit);
    return docs.map((d) => this.toDomain(d));
  }

  async *stream(monitorId: string, range: DebugTraceRange): AsyncIterable<IMonitorDebugTrace> {
    if (!Types.ObjectId.isValid(monitorId)) return;
    const cursor = MonitorDebugTraceModel.find(this.filter(monitorId, range)).sort({ timestamp: 1 }).cursor();
    for await (const doc of cursor) {
      yield this.toDomain(doc as HydratedDocument<MonitorDebugTraceDoc>);
    }
  }

  async count(monitorId: string | null, range: DebugTraceRange = {}): Promise<number> {
    if (monitorId !== null && !Types.ObjectId.isValid(monitorId)) return 0;
    return MonitorDebugTraceModel.countDocuments(this.filter(monitorId, range));
  }

  async deleteRange(monitorId: string | null, range: DebugTraceRange = {}): Promise<number> {
    if (monitorId !== null && !Types.ObjectId.isValid(monitorId)) return 0;
    const result = await MonitorDebugTraceModel.deleteMany(this.filter(monitorId, range));
    return result.deletedCount ?? 0;
  }

  /** Si un monitor supera el tope, descarta sus trazas más viejas. */
  private async enforceCap(monitorId: string): Promise<void> {
    const mId = new Types.ObjectId(monitorId);
    const total = await MonitorDebugTraceModel.countDocuments({ monitorId: mId });
    const excess = total - this.maxPerMonitor;
    if (excess <= 0) return;
    const oldest = await MonitorDebugTraceModel.find({ monitorId: mId }).sort({ timestamp: 1 }).skip(excess - 1).limit(1).select("timestamp");
    const cutoff = oldest[0]?.timestamp;
    if (cutoff) await MonitorDebugTraceModel.deleteMany({ monitorId: mId, timestamp: { $lte: cutoff } });
  }

  private filter(monitorId: string | null, range: DebugTraceRange): Record<string, unknown> {
    const filter: Record<string, unknown> = {};
    if (monitorId !== null) filter.monitorId = new Types.ObjectId(monitorId);
    if (range.from || range.to) {
      const ts: Record<string, Date> = {};
      if (range.from) ts.$gte = range.from;
      if (range.to) ts.$lte = range.to;
      filter.timestamp = ts;
    }
    return filter;
  }

  private toDomain(doc: HydratedDocument<MonitorDebugTraceDoc>): IMonitorDebugTrace {
    return {
      id: String(doc._id),
      monitorId: String(doc.monitorId),
      timestamp: doc.timestamp,
      trigger: doc.trigger as IMonitorDebugTrace["trigger"],
      durationMs: doc.durationMs,
      context: doc.context as IMonitorDebugTrace["context"],
      result: doc.result as IMonitorDebugTrace["result"],
      network: doc.network as IMonitorDebugTrace["network"],
      decision: doc.decision as IMonitorDebugTrace["decision"],
      alert: doc.alert as IMonitorDebugTrace["alert"],
    };
  }
}
