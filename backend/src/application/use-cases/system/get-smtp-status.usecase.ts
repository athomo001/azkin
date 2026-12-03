// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { isSmtpConfigured } from "../../services/smtp-configured";

export interface SmtpStatusInput {
  host?: string;
  port: number;
  secure: boolean;
  user?: string;
  password?: string;
}

export interface SmtpStatusOutput {
  configured: boolean;
  host?: string;
  port?: number;
  secure?: boolean;
}

/**
 * Caso de uso para exponer el estado de la configuración SMTP de aplicación —
 * usada para el correo de recuperación de contraseña, distinta del SMTP por canal de
 * notificación. Nunca expone la contraseña; solo si está configurada y con qué host/puerto.
 */
export class GetSmtpStatusUseCase {
  execute(smtp: SmtpStatusInput): SmtpStatusOutput {
    const configured = isSmtpConfigured(smtp); // QA-013: mismo criterio que SmtpMailer
    if (!configured) return { configured: false };
    return { configured: true, host: smtp.host, port: smtp.port, secure: smtp.secure };
  }
}
