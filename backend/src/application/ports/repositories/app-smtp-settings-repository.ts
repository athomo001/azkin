// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IAppSmtpSettings } from "../../../domain/entities/app-smtp-settings";

export interface UpsertAppSmtpSettingsData {
  notificationChannelId: string | null;
  updatedById: string;
}

/**
 * Puerto (interfaz) para la persistencia de la configuración de SMTP de aplicación (documento único).
 */
export interface IAppSmtpSettingsRepository {
  getActive(): Promise<IAppSmtpSettings | null>;
  upsert(data: UpsertAppSmtpSettingsData): Promise<IAppSmtpSettings>;
}
