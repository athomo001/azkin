// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Request, Response } from "express";
import { CreateViewerUseCase } from "../../../application/use-cases/users/create-viewer.usecase";
import { ListViewersUseCase } from "../../../application/use-cases/users/list-viewers.usecase";
import { UpdateViewerPermissionsUseCase } from "../../../application/use-cases/users/update-viewer-permissions.usecase";
import { DeleteViewerUseCase } from "../../../application/use-cases/users/delete-viewer.usecase";
import { PromoteViewerToAdminUseCase } from "../../../application/use-cases/users/promote-viewer-to-admin.usecase";
import { CreateAdminUseCase } from "../../../application/use-cases/users/create-admin.usecase";
import { ListAdminsUseCase } from "../../../application/use-cases/users/list-admins.usecase";
import { UpdateAdminUseCase } from "../../../application/use-cases/users/update-admin.usecase";
import { SetAdminBlockedUseCase } from "../../../application/use-cases/users/set-admin-blocked.usecase";
import { DeleteAdminUseCase } from "../../../application/use-cases/users/delete-admin.usecase";
import { ListThemeModesUseCase } from "../../../application/use-cases/theme-modes/list-theme-modes.usecase";
import { IUserRepository } from "../../../application/ports/repositories/user-repository";
import { IPasswordHasher } from "../../../application/ports/services/security";
import { AuthSessionService } from "../../../application/services/auth-sessions";
import { toUserOutput } from "../../../application/dtos/auth-output";
import { respondWithSession, sessionMeta } from "../session-cookie";
import { IAuditLogRepository } from "../../../application/ports/repositories/audit-log-repository";
import { assertPasswordPolicy } from "../../../application/services/password-policy";
import { NotFoundError, ValidationError } from "../../../domain/errors/domain-error";

export class UserController {
  constructor(
    private readonly listUseCase: ListViewersUseCase,
    private readonly createUseCase: CreateViewerUseCase,
    private readonly updateUseCase: UpdateViewerPermissionsUseCase,
    private readonly deleteUseCase: DeleteViewerUseCase,
    private readonly createAdminUseCase: CreateAdminUseCase,
    private readonly listAdminsUseCase: ListAdminsUseCase,
    private readonly updateAdminUseCase: UpdateAdminUseCase,
    private readonly setAdminBlockedUseCase: SetAdminBlockedUseCase,
    private readonly deleteAdminUseCase: DeleteAdminUseCase,
    private readonly usersRepo: IUserRepository,
    private readonly hasher: IPasswordHasher,
    private readonly auditLog: IAuditLogRepository,
    private readonly listThemeModes: ListThemeModesUseCase,
    private readonly sessions: AuthSessionService,
    private readonly promoteViewerUseCase?: PromoteViewerToAdminUseCase,
  ) {}

  list = async (req: Request, res: Response): Promise<void> => {
    // Solo admins pueden gestionar Viewers (validado por el router middleware)
    const adminId = req.userId!;
    const viewers = await this.listUseCase.execute(adminId);
    res.status(200).json(viewers.map(v => ({
      id: v.id,
      email: v.email,
      username: v.username,
      role: v.role,
      adminId: v.adminId,
      permissions: v.permissions,
      isTvSessionEnabled: v.isTvSessionEnabled ?? false,
      preferences: v.preferences,
    })));
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const adminId = req.userId!;
    const viewer = await this.createUseCase.execute({
      adminId,
      username: req.body.username,
      email: req.body.email,
      password: req.body.password,
      permissions: req.body.permissions,
      isTvSessionEnabled: req.body.isTvSessionEnabled,
    });
    res.status(201).json({
      id: viewer.id,
      email: viewer.email,
      username: viewer.username,
      role: viewer.role,
      adminId: viewer.adminId,
      permissions: viewer.permissions,
      isTvSessionEnabled: viewer.isTvSessionEnabled ?? false,
      preferences: viewer.preferences,
    });
  };

  updatePermissions = async (req: Request, res: Response): Promise<void> => {
    const adminId = req.userId!;
    const id = req.params.id as string;
    const viewer = await this.updateUseCase.execute({
      adminId,
      id,
      permissions: req.body.permissions,
      isTvSessionEnabled: req.body.isTvSessionEnabled,
    });
    res.status(200).json({
      id: viewer.id,
      email: viewer.email,
      username: viewer.username,
      role: viewer.role,
      adminId: viewer.adminId,
      permissions: viewer.permissions,
      isTvSessionEnabled: viewer.isTvSessionEnabled ?? false,
      preferences: viewer.preferences,
    });
  };

  promoteViewer = async (req: Request, res: Response): Promise<void> => {
    if (!this.promoteViewerUseCase) {
      throw new NotFoundError("Funcionalidad no disponible");
    }
    const admin = await this.promoteViewerUseCase.execute({
      actorId: req.userId!,
      id: req.params.id as string,
      email: req.body?.email,
    });
    res.status(200).json({
      id: admin.id,
      email: admin.email,
      role: admin.role,
      createdAt: admin.createdAt,
      isBlocked: admin.isBlocked ?? false,
    });
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    const adminId = req.userId!;
    const id = req.params.id as string;
    await this.deleteUseCase.execute(adminId, id);
    res.status(204).send();
  };

  createAdmin = async (req: Request, res: Response): Promise<void> => {
    const admin = await this.createAdminUseCase.execute({
      actorId: req.userId!,
      email: req.body.email,
      password: req.body.password,
    });
    res.status(201).json({
      id: admin.id,
      email: admin.email,
      role: admin.role,
    });
  };

  listAdmins = async (_req: Request, res: Response): Promise<void> => {
    const admins = await this.listAdminsUseCase.execute();
    res.status(200).json(admins.map((a) => ({
      id: a.id,
      email: a.email,
      role: a.role,
      createdAt: a.createdAt,
      isBlocked: a.isBlocked ?? false,
    })));
  };

  updateAdmin = async (req: Request, res: Response): Promise<void> => {
    const id = req.params.id as string;
    const admin = await this.updateAdminUseCase.execute({ actorId: req.userId!, id, email: req.body.email });
    res.status(200).json({
      id: admin.id,
      email: admin.email,
      role: admin.role,
      createdAt: admin.createdAt,
      isBlocked: admin.isBlocked ?? false,
    });
  };

  resetAdminPassword = async (req: Request, res: Response): Promise<void> => {
    const id = req.params.id as string;
    const { newPassword } = req.body;
    // Sin este chequeo, este endpoint (pensado solo para resetear la contraseña de OTRO
    // ADMIN) aceptaba igual el id de un Viewer — incluso de un Admin distinto — porque
    // `changePassword` no filtra por rol. Se verifica explícitamente que el id objetivo sea un
    // Admin antes de tocar su contraseña.
    const target = await this.usersRepo.findById(id);
    if (!target || target.role !== "admin") {
      throw new NotFoundError("Administrador no encontrado");
    }
    const passwordHash = await this.hasher.hash(newPassword);
    const success = await this.usersRepo.changePassword(id, passwordHash);
    if (!success) {
      throw new NotFoundError("Administrador no encontrado");
    }
    await this.auditLog.record({
      actorId: req.userId!,
      action: "ADMIN_PASSWORD_RESET",
      targetType: "user",
      targetIds: [id],
    });
    res.status(200).json({ message: "Contraseña actualizada exitosamente" });
  };

  setAdminBlocked = async (req: Request, res: Response): Promise<void> => {
    const actorId = req.userId!;
    const id = req.params.id as string;
    const admin = await this.setAdminBlockedUseCase.execute(actorId, id, req.body.isBlocked);
    res.status(200).json({
      id: admin.id,
      email: admin.email,
      role: admin.role,
      createdAt: admin.createdAt,
      isBlocked: admin.isBlocked ?? false,
    });
  };

  deleteAdmin = async (req: Request, res: Response): Promise<void> => {
    const actorId = req.userId!;
    const id = req.params.id as string;
    await this.deleteAdminUseCase.execute(actorId, id);
    res.status(204).send();
  };

  changeOwnPassword = async (req: Request, res: Response): Promise<void> => {
    const userId = req.userId!;
    // El schema exige la contraseña actual; sin ella, un token de acceso expuesto
    // brevemente alcanzaba para tomar control permanente de la cuenta.
    const { currentPassword, newPassword } = req.body;
    const user = await this.usersRepo.findById(userId);
    if (!user) {
      throw new NotFoundError("Usuario no encontrado");
    }
    assertPasswordPolicy(newPassword, user.role === "admin" ? "admin" : "viewer");
    const matches = await this.hasher.compare(currentPassword, user.passwordHash);
    if (!matches) {
      // 400 y no 401: el interceptor del frontend trata todo 401 como sesión vencida (renueva,
      // reintenta y, si vuelve a fallar, manda al login) — una contraseña mal tipeada no debe cerrar la sesión.
      throw new ValidationError("La contraseña actual no es correcta");
    }
    const passwordHash = await this.hasher.hash(newPassword);
    await this.usersRepo.changePassword(userId, passwordHash);
    await this.auditLog.record({
      actorId: userId,
      action: "OWN_PASSWORD_CHANGE",
      targetType: "user",
      targetIds: [userId],
    });
    // ChangePassword incrementó tokenVersion, así que TODAS las sesiones de la cuenta
    // (otros equipos, TVs, un atacante con un token robado) quedaron invalidadas — incluida esta.
    // Se reemite la sesión actual para que quien cambió la contraseña no sea expulsado.
    const updated = await this.usersRepo.findById(userId);
    if (!updated) {
      throw new NotFoundError("Usuario no encontrado");
    }
    // Se cierran todas las sesiones de la cuenta y se abre una nueva para este dispositivo.
    await this.sessions.endAll(userId);
    const issued = await this.sessions.start(updated, sessionMeta(req));
    respondWithSession(req, res, 200, { ...issued, user: toUserOutput(updated) });
  };

  /**
   * Cierra la sesión en todos los dispositivos de la cuenta (incluidos tokens anteriores a
   * las sesiones, vía tokenVersion) y abre una nueva solo para quien lo pidió.
   */
  logoutAll = async (req: Request, res: Response): Promise<void> => {
    const userId = req.userId!;
    await this.usersRepo.incrementTokenVersion(userId);
    const closed = await this.sessions.endAll(userId);
    const updated = await this.usersRepo.findById(userId);
    if (!updated) {
      throw new NotFoundError("Usuario no encontrado");
    }
    await this.auditLog.record({
      actorId: userId,
      action: "SESSIONS_REVOKED",
      targetType: "user",
      targetIds: [userId],
      metadata: { closedSessions: closed },
    });
    const issued = await this.sessions.start(updated, sessionMeta(req));
    respondWithSession(req, res, 200, { ...issued, user: toUserOutput(updated) });
  };

  changeViewerPassword = async (req: Request, res: Response): Promise<void> => {
    const adminId = req.userId!;
    const viewerId = req.params.id as string;
    const { newPassword } = req.body;

    // Verificar que el viewer pertenece a este admin
    const viewer = await this.usersRepo.findViewerById(adminId, viewerId);
    if (!viewer) {
      throw new NotFoundError("Viewer no encontrado o no autorizado");
    }

    const passwordHash = await this.hasher.hash(newPassword);
    await this.usersRepo.changePassword(viewerId, passwordHash);
    await this.auditLog.record({
      actorId: adminId,
      action: "VIEWER_PASSWORD_RESET",
      targetType: "user",
      targetIds: [viewerId],
    });
    res.status(200).json({ message: "Contraseña del Viewer actualizada" });
  };

  /**
   * Actualiza las preferencias visuales del usuario autenticado (Modo Temático activo, ver
   * spec/07-modos-tematicos.md §6.4).
   */
  updatePreferences = async (req: Request, res: Response): Promise<void> => {
    const userId = req.userId!;
    const { themeMode } = req.body;

    if (themeMode !== null) {
      const modes = await this.listThemeModes.execute();
      const isValid = modes.some((m) => m.id === themeMode && m.enabled);
      if (!isValid) {
        throw new ValidationError("themeMode inválido");
      }
    }

    // Actualizar directamente en el repositorio
    await this.usersRepo.updatePreferences(userId, { themeMode });
    res.status(200).json({ success: true, preferences: { themeMode } });
  };
}
