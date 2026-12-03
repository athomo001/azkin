// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
export interface MonitoringEngineConfig {
  degradedLatencyMs: number;
  acceleratedIntervalSeconds: number;
  // Guarda anti-flapping (AZ-071): ver ExecuteCheckUseCase.
  flapThreshold: number;
  flapWindowSeconds: number;
}

/**
 * Resuelve la configuración efectiva del motor de monitoreo (override del admin, o el valor de
 * `.env` si no hay override) — se llama en cada chequeo, ver `ExecuteCheckUseCase`.
 */
export interface IMonitoringEngineConfigResolver {
  resolve(): Promise<MonitoringEngineConfig>;
}
