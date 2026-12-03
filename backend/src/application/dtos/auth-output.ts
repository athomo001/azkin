// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
export interface UserOutput {
  id: string;
  email?: string;
  username?: string;
  role: string;
  adminId?: string;
  permissions: { type: string; value?: string }[];
  isTvSessionEnabled: boolean;
  preferences: {
    themeMode: string | null;
  };
}

export interface AuthOutput {
  token: string;
  /** Token de larga duración (7 días) para renovar la sesión — nunca se expone en el body de la
   * respuesta; el controller lo extrae y lo persiste como cookie HttpOnly. */
  refreshToken: string;
  user: UserOutput;
}

/** Datos del usuario que viajan junto con la sesión (login, registro, refresh, cambio de contraseña). */
export function toUserOutput(user: {
  id: string;
  email?: string;
  username?: string;
  role: string;
  adminId?: string;
  permissions?: { type: string; value?: string }[];
  isTvSessionEnabled?: boolean;
  preferences?: { themeMode?: string | null };
}): UserOutput {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    role: user.role,
    adminId: user.adminId,
    permissions: user.permissions ?? [],
    isTvSessionEnabled: user.isTvSessionEnabled ?? false,
    preferences: { themeMode: user.preferences?.themeMode ?? null },
  };
}
