// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
export type UserRole = "admin" | "viewer";

export interface IUserPermission {
  type: "all" | "group" | "monitor";
  value?: string; // Nombre del Monitor Group o ID del monitor individual autorizado
}

/**
 * Entidad pura que representa a un usuario dentro del dominio de Azkin.
 * Define la estructura y los roles de acceso (Admin y Viewer) con sus permisos correspondientes.
 */
export interface IUser {
  id: string;
  email?: string;
  username?: string;
  passwordHash: string; // Hash de contraseña para autenticación (seguridad, no expuesto al exterior)
  role: UserRole;
  adminId?: string; // ID del administrador propietario (requerido solo si el rol es "viewer")
  permissions: IUserPermission[]; // Listado de permisos de lectura asignados para el viewer
  isTvSessionEnabled?: boolean; // Habilita sesiones de visualización prolongadas (ej. 1 año) para TV
  resetPasswordTokenHash?: string | null; // hash SHA-256 del token de recuperación vigente (nunca el token en claro)
  resetPasswordExpiresAt?: Date | null; // expiración corta del token de recuperación
  isBlocked?: boolean; // Cuenta bloqueada por otro admin; impide login/refresh
  /**
   * QA-004: versión de las credenciales. Se incrementa en cada cambio/reseteo de contraseña y viaja
   * en el JWT (claim `tv`); un token emitido con una versión anterior se rechaza, así cambiar la
   * contraseña cierra todas las sesiones abiertas (incluidas las TV de larga duración).
   */
  tokenVersion?: number;
  preferences: {
    themeMode: string | null; // id del Modo Temático activo (carpeta de assets/huevo/), o null = ninguno
  };
  createdAt: Date;
  updatedAt: Date;
}
