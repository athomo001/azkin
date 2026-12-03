// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IMonitoringEngineSettings } from "../../../domain/entities/monitoring-engine-settings";

export interface UpsertMonitoringEngineSettingsData {
  degradedLatencyMs: number | null;
  acceleratedIntervalSeconds: number | null;
  flapThreshold: number | null;
  flapWindowSeconds: number | null;
  updatedById: string;
}

/**
 * Puerto (interfaz) para el singleton de overrides del motor de monitoreo. Mismo patrón que
 * `IAppSmtpSettingsRepository`: un único documento, `getActive()`/`upsert()`.
 */
export interface IMonitoringEngineSettingsRepository {
  getActive(): Promise<IMonitoringEngineSettings | null>;
  upsert(data: UpsertMonitoringEngineSettingsData): Promise<IMonitoringEngineSettings>;
}
