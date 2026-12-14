// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { IUser } from "../../../domain/entities/user";

export interface CreateUserData {
  email: string;
  /** Opcional: permite iniciar sesión también por nombre de usuario, no solo por email. */
  username?: string;
  passwordHash: string;
}

export interface CreateViewerData {
  email?: string;
  username?: string;
  passwordHash: string;
  role: "viewer";
  adminId: string; // ID del administrador propietario
  permissions: IUser["permissions"];
  isTvSessionEnabled?: boolean;
}

export interface UpdateViewerPermissionsData {
  permissions: IUser["permissions"];
  isTvSessionEnabled?: boolean;
}

/**
 * Puerto (interfaz) para el repositorio que gestionará la persistencia de usuarios (User).
 * Define métodos de registro, inicio de sesión y administración de Viewers vinculados.
 */
export interface IUserRepository {
  create(data: CreateUserData): Promise<IUser>;
  /** Debe incluir el passwordHash para procesos de login. */
  findByEmail(email: string): Promise<IUser | null>;
  findByIdentifier(identifier: string): Promise<IUser | null>;
  findById(id: string): Promise<IUser | null>;
  changePassword(id: string, newPasswordHash: string): Promise<boolean>;
  /** Cantidad total de cuentas con rol admin (usado para el auto-bootstrap de registro). */
  countAdmins(): Promise<number>;
  findAllAdmins(): Promise<IUser[]>;
  /** Invalida todos los tokens emitidos para la cuenta (cerrar todas las sesiones). */
  incrementTokenVersion(id: string): Promise<void>;
  /** Todos los viewers del sistema, sin filtrar por admin propietario (respaldo/exportación completa). */
  findAllViewersGlobal(): Promise<IUser[]>;
  // Gestión de otras cuentas Admin
  updateAdminEmail(id: string, email: string): Promise<IUser | null>;
  setAdminBlocked(id: string, isBlocked: boolean): Promise<IUser | null>;
  deleteAdmin(id: string): Promise<boolean>;
  setPasswordResetToken(userId: string, tokenHash: string, expiresAt: Date): Promise<void>;
  /** Busca por el hash del token vigente (no expirado). Null si no existe o ya expiró. */
  /**
   * Busca la cuenta con ese token vigente y lo invalida en la misma operación atómica.
   * De dos peticiones simultáneas con el mismo token, solo una obtiene la cuenta.
   */
  consumePasswordResetToken(tokenHash: string): Promise<IUser | null>;
  /** Rol de la cuenta dueña de un token de recuperación vigente, sin consumirlo; null si no hay. */
  findRoleByValidResetToken(tokenHash: string): Promise<IUser["role"] | null>;

  // Administración de Viewers por parte de un Admin
  createViewer(data: CreateViewerData): Promise<IUser>;
  findAllViewers(adminId: string): Promise<IUser[]>;
  findViewerById(adminId: string, id: string): Promise<IUser | null>;
  updateViewerPermissions(adminId: string, id: string, data: UpdateViewerPermissionsData): Promise<IUser | null>;
  /** Promueve un Viewer propiedad de `adminId` a cuenta Admin global. */
  promoteViewerToAdmin(adminId: string, id: string, email: string): Promise<IUser | null>;
  deleteViewer(adminId: string, id: string): Promise<boolean>;
  updatePreferences(userId: string, prefs: { themeMode: string | null }): Promise<void>;
  /**
   * Purga total de cuentas: elimina todos los admins y viewers salvo `keepUserId`.
   * Usado por el botón "Purgar instancia" para dejar el sistema como recién instalado,
   * conservando únicamente al admin sembrado por AZKIN_FIRST_ADMIN_* del .env.
   */
  deleteAllUsersExcept(keepUserId: string): Promise<{ deletedAdmins: number; deletedViewers: number }>;
}
