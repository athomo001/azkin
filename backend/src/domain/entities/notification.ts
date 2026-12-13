// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { AlertEventType } from "../value-objects/alert-event-type";

export type NotificationType = "email" | "slack" | "telegram" | "discord" | "webhook";

export interface INotificationTemplate {
  subject?: string; // usado solo por el canal email
  body: string; // texto (slack/discord/telegram/email) o JSON (webhook), con variables {{var}}
}

// Tipos discriminados por canal para `config` — reemplazan los `as any` que existían en
// multichannel-notifier.ts. `INotification.config` sigue siendo `Record<string, unknown>` en el
// dominio (el shape real depende de `type`); estas interfaces documentan y tipan ese contrato en
// el borde donde se conoce el canal (los senders de `MultichannelNotifier`).
export interface SlackConfig {
  webhookUrl?: string;
}

export interface DiscordConfig {
  webhookUrl?: string;
}

export interface TelegramConfig {
  botToken?: string;
  chatId?: string;
}

export interface WebhookConfig {
  webhookUrl?: string;
}

export interface EmailConfig {
  email?: string;
  emailRecipient?: string;
  emails?: string[];
  /**
   * Si es `true`, el canal no guarda servidor propio: envía con el SMTP de aplicación vigente
   * (`ISmtpConfigResolver`: AZKIN_SMTP_* o el canal reutilizado en /settings → Sistema), resuelto
   * en cada envío. Los campos `smtp*` se ignoran.
   */
  useAppSmtp?: boolean;
  smtpHost?: string;
  smtpPort?: string | number;
  smtpUsername?: string;
  smtpPassword?: string;
  smtpSecure?: boolean;
  smtpFrom?: string;
}

/**
 * Entidad pura que representa una configuración de canal de notificación (Notification) en el dominio de Azkin.
 * Define la estructura y el proveedor de notificaciones al cual se enviarán alertas sobre los monitores asociados.
 */
export interface INotification {
  id: string;
  userId: string; // ID del administrador propietario del canal
  name: string; // Nombre descriptivo del canal (ej. "Slack Equipo Web")
  type: NotificationType; // Tipo de canal de alertas
  config: Record<string, unknown>; // Parámetros específicos de configuración (tokens, urls, credenciales, etc.)
  isActive: boolean; // Indica si el canal de notificación se encuentra activo
  events: AlertEventType[] | "all"; // Enrutamiento: "all" o lista explícita de eventos suscritos
  templates: Partial<Record<AlertEventType, INotificationTemplate>>; // Plantillas por evento
  createdAt: Date;
  updatedAt: Date;
}
