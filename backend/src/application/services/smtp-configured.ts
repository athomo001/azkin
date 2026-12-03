// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { SmtpConfig } from "../ports/services/smtp-config-resolver";

/**
 * Único criterio de "SMTP de aplicación configurado": host, usuario y contraseña.
 * Debe coincidir con lo que exige `SmtpMailer`; si no, /settings mostraría "configurado" mientras
 * los correos caen al mock.
 */
export function isSmtpConfigured(cfg: Pick<SmtpConfig, "host" | "user" | "password">): boolean {
  return !!(cfg.host && cfg.user && cfg.password);
}
