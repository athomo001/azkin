// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Request, Response } from "express";
import { GetSmtpStatusUseCase } from "../../../application/use-cases/system/get-smtp-status.usecase";
import { SendTestEmailUseCase } from "../../../application/use-cases/system/send-test-email.usecase";
import { GetAppSmtpChannelUseCase } from "../../../application/use-cases/system/get-app-smtp-channel.usecase";
import { SetAppSmtpChannelUseCase } from "../../../application/use-cases/system/set-app-smtp-channel.usecase";
import { GetMonitoringEngineSettingsUseCase } from "../../../application/use-cases/system/get-monitoring-engine-settings.usecase";
import { SetMonitoringEngineSettingsUseCase } from "../../../application/use-cases/system/set-monitoring-engine-settings.usecase";
import { GetSponsorStatusUseCase } from "../../../application/use-cases/system/get-sponsor-status.usecase";
import { GetInstanceIdentityUseCase } from "../../../application/use-cases/system/get-instance-identity.usecase";
import { ISmtpConfigResolver } from "../../../application/ports/services/smtp-config-resolver";
import { ValidationError } from "../../../domain/errors/domain-error";

export class SystemController {
  constructor(
    private readonly getSmtpStatusUseCase: GetSmtpStatusUseCase,
    private readonly sendTestEmailUseCase: SendTestEmailUseCase,
    private readonly smtpConfigResolver: ISmtpConfigResolver,
    private readonly getAppSmtpChannelUseCase: GetAppSmtpChannelUseCase,
    private readonly setAppSmtpChannelUseCase: SetAppSmtpChannelUseCase,
    private readonly getMonitoringEngineSettingsUseCase: GetMonitoringEngineSettingsUseCase,
    private readonly setMonitoringEngineSettingsUseCase: SetMonitoringEngineSettingsUseCase,
    private readonly getSponsorStatusUseCase: GetSponsorStatusUseCase,
    private readonly getInstanceIdentityUseCase: GetInstanceIdentityUseCase,
  ) {}

  getSmtpStatus = async (_req: Request, res: Response): Promise<void> => {
    const resolved = await this.smtpConfigResolver.resolve();
    const status = this.getSmtpStatusUseCase.execute({
      host: resolved.host,
      port: resolved.port ?? 587,
      secure: resolved.secure ?? false,
      user: resolved.user,
      password: resolved.password,
    });
    res.status(200).json(status);
  };

  sendTestEmail = async (req: Request, res: Response): Promise<void> => {
    const recipient = req.body.recipient;
    if (typeof recipient !== "string" || !recipient.includes("@")) {
      throw new ValidationError("Se requiere un correo destinatario válido");
    }
    await this.sendTestEmailUseCase.execute(recipient);
    res.status(200).json({ message: "Correo de prueba enviado exitosamente." });
  };

  /**
   * Devuelve qué canal de notificación (si alguno) está siendo reutilizado como SMTP de
   * aplicación en vez de `AZKIN_SMTP_*`.
   */
  getAppSmtpChannel = async (_req: Request, res: Response): Promise<void> => {
    const result = await this.getAppSmtpChannelUseCase.execute();
    res.status(200).json(result);
  };

  /**
   * Elige (o quita, con `null`) el canal de notificación de tipo email a reutilizar como SMTP
   * de aplicación.
   */
  setAppSmtpChannel = async (req: Request, res: Response): Promise<void> => {
    const actorId = req.adminId!;
    const notificationChannelId = req.body.notificationChannelId ?? null;
    await this.setAppSmtpChannelUseCase.execute(actorId, notificationChannelId);
    res.status(200).json({ message: "SMTP de aplicación actualizado." });
  };

  /**
   * Devuelve los overrides vigentes de latencia de degradación / intervalo acelerado / guarda
   * anti-flapping, junto con los valores de `.env` que aplican si no hay override (para
   * mostrarlos en la UI).
   */
  getMonitoringEngineSettings = async (_req: Request, res: Response): Promise<void> => {
    const result = await this.getMonitoringEngineSettingsUseCase.execute();
    res.status(200).json(result);
  };

  /**
   * Fija (o restablece, con `null`) los overrides de latencia de degradación / intervalo
   * acelerado / guarda anti-flapping del motor de monitoreo.
   */
  setMonitoringEngineSettings = async (req: Request, res: Response): Promise<void> => {
    const actorId = req.adminId!;
    await this.setMonitoringEngineSettingsUseCase.execute(actorId, {
      degradedLatencyMs: req.body.degradedLatencyMs,
      acceleratedIntervalSeconds: req.body.acceleratedIntervalSeconds,
      flapThreshold: req.body.flapThreshold,
      flapWindowSeconds: req.body.flapWindowSeconds,
    });
    res.status(200).json({ message: "Configuración del motor de monitoreo actualizada." });
  };

  getSponsorStatus = async (_req: Request, res: Response): Promise<void> => {
    const result = await this.getSponsorStatusUseCase.execute();
    res.status(200).json(result);
  };

  getInstanceIdentity = async (_req: Request, res: Response): Promise<void> => {
    const result = await this.getInstanceIdentityUseCase.execute();
    res.status(200).json(result);
  };
}
