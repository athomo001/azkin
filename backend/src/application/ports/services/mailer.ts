// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
export interface SendMailAttachment {
  filename: string;
  content: Buffer;
  contentType?: string;
  /** Content-ID para referenciar el adjunto como imagen inline en `html` (ej. `<img src="cid:logo">`). */
  cid?: string;
}

export interface SendMailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: SendMailAttachment[];
}

export interface SendMailOptions {
  /** Si es true, propaga el error en vez de caer a modo mock (usado por el test de SMTP). */
  throwOnFailure?: boolean;
}

/**
 * Puerto (interfaz) para el envío de correos transaccionales de aplicación
 * (ej. recuperación de contraseña), independiente de los canales de alerta de monitores.
 */
export interface IMailer {
  send(input: SendMailInput, options?: SendMailOptions): Promise<void>;
}
