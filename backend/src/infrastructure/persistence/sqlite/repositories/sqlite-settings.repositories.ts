// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  IAppSmtpSettingsRepository,
  UpsertAppSmtpSettingsData,
} from "../../../../application/ports/repositories/app-smtp-settings-repository";
import {
  IFederationSettingsRepository,
  UpsertFederationSettingsData,
} from "../../../../application/ports/repositories/federation-settings-repository";
import {
  IMonitoringEngineSettingsRepository,
  UpsertMonitoringEngineSettingsData,
} from "../../../../application/ports/repositories/monitoring-engine-settings-repository";
import {
  IThemeModeSettingsRepository,
  UpsertThemeModeSettingsData,
} from "../../../../application/ports/repositories/theme-mode-settings-repository";
import { IAppSmtpSettings } from "../../../../domain/entities/app-smtp-settings";
import { IFederationSettings } from "../../../../domain/entities/federation-settings";
import { IMonitoringEngineSettings } from "../../../../domain/entities/monitoring-engine-settings";
import { IThemeModeSettings } from "../../../../domain/entities/theme-mode-settings";
import { fromJson, fromMsRequired, toJson } from "../convert";
import { requireId } from "../ids";
import { SqliteDb } from "../sqlite-db";
import { SINGLETON_IDS } from "./singleton-ids";

/**
 * Configuraciones globales de una sola fila. `upsert` crea la fila la primera vez y la actualiza
 * después, en una sola sentencia (equivale al `findByIdAndUpdate` con `upsert` de 1.x).
 */

type Clock = () => number;

interface AppSmtpSettingsRow {
  id: string;
  notification_channel_id: string | null;
  updated_by_id: string;
  updated_at: number;
}

export class SqliteAppSmtpSettingsRepository implements IAppSmtpSettingsRepository {
  constructor(
    private readonly db: SqliteDb,
    private readonly now: Clock = Date.now,
  ) {}

  async getActive(): Promise<IAppSmtpSettings | null> {
    const row = this.db.get<AppSmtpSettingsRow>("SELECT * FROM app_smtp_settings WHERE id = ?", [SINGLETON_IDS.appSmtpSettings]);
    return row ? toAppSmtpSettings(row) : null;
  }

  async upsert(data: UpsertAppSmtpSettingsData): Promise<IAppSmtpSettings> {
    const row = this.db.get<AppSmtpSettingsRow>(
      `INSERT INTO app_smtp_settings (id, notification_channel_id, updated_by_id, updated_at)
       VALUES (:id, :channel, :updatedBy, :now)
       ON CONFLICT (id) DO UPDATE SET
         notification_channel_id = excluded.notification_channel_id,
         updated_by_id = excluded.updated_by_id,
         updated_at = excluded.updated_at
       RETURNING *`,
      {
        id: SINGLETON_IDS.appSmtpSettings,
        channel: data.notificationChannelId ? requireId(data.notificationChannelId, "notificationChannelId") : null,
        updatedBy: requireId(data.updatedById, "updatedById"),
        now: this.now(),
      },
    );
    return toAppSmtpSettings(row!);
  }
}

function toAppSmtpSettings(row: AppSmtpSettingsRow): IAppSmtpSettings {
  return {
    id: row.id,
    notificationChannelId: row.notification_channel_id,
    updatedAt: fromMsRequired(row.updated_at),
    updatedById: row.updated_by_id,
  };
}

interface MonitoringEngineSettingsRow {
  id: string;
  degraded_latency_ms: number | null;
  accelerated_interval_seconds: number | null;
  flap_threshold: number | null;
  flap_window_seconds: number | null;
  updated_by_id: string;
  updated_at: number;
}

export class SqliteMonitoringEngineSettingsRepository implements IMonitoringEngineSettingsRepository {
  constructor(
    private readonly db: SqliteDb,
    private readonly now: Clock = Date.now,
  ) {}

  async getActive(): Promise<IMonitoringEngineSettings | null> {
    const row = this.db.get<MonitoringEngineSettingsRow>("SELECT * FROM monitoring_engine_settings WHERE id = ?", [
      SINGLETON_IDS.monitoringEngineSettings,
    ]);
    return row ? toMonitoringEngineSettings(row) : null;
  }

  async upsert(data: UpsertMonitoringEngineSettingsData): Promise<IMonitoringEngineSettings> {
    const row = this.db.get<MonitoringEngineSettingsRow>(
      `INSERT INTO monitoring_engine_settings
         (id, degraded_latency_ms, accelerated_interval_seconds, flap_threshold, flap_window_seconds, updated_by_id, updated_at)
       VALUES (:id, :degraded, :accelerated, :flapThreshold, :flapWindow, :updatedBy, :now)
       ON CONFLICT (id) DO UPDATE SET
         degraded_latency_ms = excluded.degraded_latency_ms,
         accelerated_interval_seconds = excluded.accelerated_interval_seconds,
         flap_threshold = excluded.flap_threshold,
         flap_window_seconds = excluded.flap_window_seconds,
         updated_by_id = excluded.updated_by_id,
         updated_at = excluded.updated_at
       RETURNING *`,
      {
        id: SINGLETON_IDS.monitoringEngineSettings,
        degraded: data.degradedLatencyMs,
        accelerated: data.acceleratedIntervalSeconds,
        flapThreshold: data.flapThreshold,
        flapWindow: data.flapWindowSeconds,
        updatedBy: requireId(data.updatedById, "updatedById"),
        now: this.now(),
      },
    );
    return toMonitoringEngineSettings(row!);
  }
}

function toMonitoringEngineSettings(row: MonitoringEngineSettingsRow): IMonitoringEngineSettings {
  return {
    id: row.id,
    degradedLatencyMs: row.degraded_latency_ms,
    acceleratedIntervalSeconds: row.accelerated_interval_seconds,
    flapThreshold: row.flap_threshold,
    flapWindowSeconds: row.flap_window_seconds,
    updatedAt: fromMsRequired(row.updated_at),
    updatedById: row.updated_by_id,
  };
}

interface FederationSettingsRow {
  id: string;
  own_url: string | null;
  updated_by_id: string;
  updated_at: number;
}

export class SqliteFederationSettingsRepository implements IFederationSettingsRepository {
  constructor(
    private readonly db: SqliteDb,
    private readonly now: Clock = Date.now,
  ) {}

  async getActive(): Promise<IFederationSettings | null> {
    const row = this.db.get<FederationSettingsRow>("SELECT * FROM federation_settings WHERE id = ?", [SINGLETON_IDS.federationSettings]);
    return row ? toFederationSettings(row) : null;
  }

  async upsert(data: UpsertFederationSettingsData): Promise<IFederationSettings> {
    const row = this.db.get<FederationSettingsRow>(
      `INSERT INTO federation_settings (id, own_url, updated_by_id, updated_at)
       VALUES (:id, :ownUrl, :updatedBy, :now)
       ON CONFLICT (id) DO UPDATE SET
         own_url = excluded.own_url,
         updated_by_id = excluded.updated_by_id,
         updated_at = excluded.updated_at
       RETURNING *`,
      { id: SINGLETON_IDS.federationSettings, ownUrl: data.ownUrl, updatedBy: requireId(data.updatedById, "updatedById"), now: this.now() },
    );
    return toFederationSettings(row!);
  }
}

function toFederationSettings(row: FederationSettingsRow): IFederationSettings {
  return {
    id: row.id,
    ownUrl: row.own_url ?? undefined,
    updatedAt: fromMsRequired(row.updated_at),
    updatedById: row.updated_by_id,
  };
}

interface ThemeModeSettingsRow {
  id: string;
  disabled_mode_ids: string;
  updated_by_id: string;
  updated_at: number;
}

export class SqliteThemeModeSettingsRepository implements IThemeModeSettingsRepository {
  constructor(
    private readonly db: SqliteDb,
    private readonly now: Clock = Date.now,
  ) {}

  async getActive(): Promise<IThemeModeSettings | null> {
    const row = this.db.get<ThemeModeSettingsRow>("SELECT * FROM theme_mode_settings WHERE id = ?", [SINGLETON_IDS.themeModeSettings]);
    return row ? toThemeModeSettings(row) : null;
  }

  async upsert(data: UpsertThemeModeSettingsData): Promise<IThemeModeSettings> {
    const row = this.db.get<ThemeModeSettingsRow>(
      `INSERT INTO theme_mode_settings (id, disabled_mode_ids, updated_by_id, updated_at)
       VALUES (:id, :disabled, :updatedBy, :now)
       ON CONFLICT (id) DO UPDATE SET
         disabled_mode_ids = excluded.disabled_mode_ids,
         updated_by_id = excluded.updated_by_id,
         updated_at = excluded.updated_at
       RETURNING *`,
      {
        id: SINGLETON_IDS.themeModeSettings,
        disabled: toJson(data.disabledModeIds),
        updatedBy: requireId(data.updatedById, "updatedById"),
        now: this.now(),
      },
    );
    return toThemeModeSettings(row!);
  }
}

function toThemeModeSettings(row: ThemeModeSettingsRow): IThemeModeSettings {
  return {
    id: row.id,
    disabledModeIds: fromJson<string[]>(row.disabled_mode_ids, []),
    updatedAt: fromMsRequired(row.updated_at),
    updatedById: row.updated_by_id,
  };
}
