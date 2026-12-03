// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Request, Response } from "express";
import { RegisterUseCase } from "../../../application/use-cases/auth/register.usecase";
import { LoginUseCase } from "../../../application/use-cases/auth/login.usecase";
import { RefreshUseCase } from "../../../application/use-cases/auth/refresh.usecase";
import { RequestPasswordResetUseCase } from "../../../application/use-cases/auth/request-password-reset.usecase";
import { ResetPasswordUseCase } from "../../../application/use-cases/auth/reset-password.usecase";
import { LogoutUseCase } from "../../../application/use-cases/auth/logout.usecase";
import { IUserRepository } from "../../../application/ports/repositories/user-repository";
import { ISmtpConfigResolver } from "../../../application/ports/services/smtp-config-resolver";
import { isSmtpConfigured } from "../../../application/services/smtp-configured";
import { UnauthorizedError } from "../../../domain/errors/domain-error";
import { logger } from "../../logger";
import { getErrorMessage } from "../../../application/services/get-error-message";
import { REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH, bearerToken, respondWithSession, sessionMeta } from "../session-cookie";


export class AuthController {
  constructor(
    private readonly registerUseCase: RegisterUseCase,
    private readonly loginUseCase: LoginUseCase,
    private readonly refreshUseCase: RefreshUseCase,
    private readonly requestPasswordResetUseCase: RequestPasswordResetUseCase,
    private readonly resetPasswordUseCase: ResetPasswordUseCase,
    private readonly logoutUseCase: LogoutUseCase,
    private readonly users: IUserRepository,
    private readonly smtpConfigResolver: ISmtpConfigResolver,
    private readonly appUrl?: string,
  ) {}

  register = async (req: Request, res: Response): Promise<void> => {
    const result = await this.registerUseCase.execute({ ...req.body, meta: sessionMeta(req) });
    respondWithSession(req, res, 201, result);
  };

  login = async (req: Request, res: Response): Promise<void> => {
    const result = await this.loginUseCase.execute({ ...req.body, meta: sessionMeta(req) });
    respondWithSession(req, res, 200, result);
  };

  /**
   * Renueva la sesión a partir de la cookie HttpOnly de refresh.
   * Nunca lee el refresh token del body: solo la cookie, para que sea inaccesible a JS (XSS).
   */
  refresh = async (req: Request, res: Response): Promise<void> => {
    const refreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
    if (!refreshToken) {
      throw new UnauthorizedError("No hay sesión que renovar");
    }
    const result = await this.refreshUseCase.execute({ token: refreshToken, meta: sessionMeta(req) });
    respondWithSession(req, res, 200, result);
  };

  /** Cierra la sesión en el servidor (QA-041) y borra la cookie de refresh. */
  logout = async (req: Request, res: Response): Promise<void> => {
    await this.logoutUseCase.execute({ refreshToken: req.cookies?.[REFRESH_COOKIE_NAME], accessToken: bearerToken(req) });
    res.clearCookie(REFRESH_COOKIE_NAME, { path: REFRESH_COOKIE_PATH });
    res.status(200).json({ message: "Sesión cerrada correctamente." });
  };

  // El frontend consulta este endpoint público para decidir si mostrar el CTA de registro.
  bootstrapStatus = async (_req: Request, res: Response): Promise<void> => {
    const adminCount = await this.users.countAdmins();
    // QA-003: sin SMTP la recuperación por correo no puede funcionar — se avisa en /forgot-password
    // en vez de responder "te enviamos instrucciones" a un correo que nunca va a salir. Es un
    // booleano: no expone host, usuario ni ningún otro detalle del SMTP.
    const passwordRecoveryAvailable = isSmtpConfigured(await this.smtpConfigResolver.resolve());
    res.status(200).json({ canRegister: adminCount === 0, passwordRecoveryAvailable });
  };

  forgotPassword = async (req: Request, res: Response): Promise<void> => {
    // QA-028: no se espera el resultado — generar el token y enviar el correo solo ocurre si la
    // cuenta existe, así que esperar hacía que el tiempo de respuesta revelara si el correo existe.
    // Los fallos de envío quedan en la auditoría (QA-003) y en el log.
    void this.requestPasswordResetUseCase.execute({ email: req.body.email, appUrl: this.appUrl }).catch((err: unknown) => {
      logger.error(`[Auth] Fallo al procesar la recuperación de contraseña: ${getErrorMessage(err)}`);
    });
    // Respuesta genérica: nunca revela si el correo existe (anti-enumeración).
    res.status(200).json({ message: "Si el correo existe, se enviaron instrucciones de recuperación." });
  };

  resetPassword = async (req: Request, res: Response): Promise<void> => {
    await this.resetPasswordUseCase.execute({ token: req.body.token, newPassword: req.body.newPassword });
    res.status(200).json({ message: "Contraseña restablecida correctamente." });
  };
}
