// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
/**
 * Overrides opcionales sobre las constantes del motor de monitoreo configuradas por `.env`
 * (`AZKIN_DEGRADED_LATENCY_MS`/`AZKIN_ACCELERATED_INTERVAL_SECONDS`). `null` en cualquier campo
 * significa "usar el valor de entorno" — mismo patrón que `AppSmtpSettings`.
 */
export interface IMonitoringEngineSettings {
  id: string;
  degradedLatencyMs: number | null;
  acceleratedIntervalSeconds: number | null;
  // Guarda anti-flapping (AZ-071): ver ExecuteCheckUseCase.
  flapThreshold: number | null;
  flapWindowSeconds: number | null;
  updatedAt: Date;
  updatedById: string;
}
