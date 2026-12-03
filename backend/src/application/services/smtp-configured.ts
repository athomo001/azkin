// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { SmtpConfig } from "../ports/services/smtp-config-resolver";

/**
 * Único criterio de "SMTP de aplicación configurado": host, usuario y contraseña.
 * QA-013: antes el estado de /settings lo daba por configurado con solo host + usuario, mientras que
 * `SmtpMailer` exige también la contraseña — la UI decía "configurado" y los correos caían a mock.
 */
export function isSmtpConfigured(cfg: Pick<SmtpConfig, "host" | "user" | "password">): boolean {
  return !!(cfg.host && cfg.user && cfg.password);
}
