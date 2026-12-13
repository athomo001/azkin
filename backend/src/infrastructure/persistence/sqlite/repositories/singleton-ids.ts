// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial

/** IDs fijos de las filas únicas, los mismos que usaba 1.x en MongoDB (y que exige 001-initial.sql). */
export const SINGLETON_IDS = {
  appSmtpSettings: "000000000000000000000002",
  monitoringEngineSettings: "000000000000000000000003",
  federationSettings: "000000000000000000000004",
  themeModeSettings: "000000000000000000000005",
  instanceIdentity: "000000000000000000000006",
  /** Alertas de CVE (spec 11); no existía en 1.x. */
  vulnerabilitySettings: "000000000000000000000007",
} as const;
