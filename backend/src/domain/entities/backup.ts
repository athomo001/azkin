// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
export type BackupStrategy = "accumulate" | "replace";

/** Cuenta Admin tal como viaja dentro de un respaldo completo — incluye `passwordHash`. */
export interface IBackupAdmin {
  email: string;
  username?: string;
  passwordHash: string;
  isBlocked?: boolean;
  preferences?: { themeMode: string | null };
}

/**
 * Viewer tal como viaja dentro de un respaldo completo. `adminIdentifier` referencia al admin
 * propietario por email (o username si no tiene email) en vez de por su ID — el ID original
 * no sirve al restaurar en una instancia donde los admins se recrean con IDs nuevos.
 */
export interface IBackupViewerPermission {
  type: "all" | "group" | "monitor";
  value?: string;
  /** Referencia portátil para re-enlazar permisos de monitor si cambian los IDs al restaurar. */
  monitorName?: string;
  monitorTarget?: string;
}

export interface IBackupViewer {
  email?: string;
  username?: string;
  passwordHash: string;
  adminIdentifier: string;
  permissions: IBackupViewerPermission[];
  isTvSessionEnabled?: boolean;
}

export interface IBackupPayload {
  version: string;
  exportedAt: string;
  monitors: unknown[];
  /**
   * Secciones agregadas en la v2.0 del formato de respaldo — opcionales para poder seguir
   * leyendo archivos v1.0 ya descargados (solo monitores) sin que la importación falle.
   * Contienen credenciales (`passwordHash`): un respaldo completo debe tratarse como secreto,
   * no solo como configuración.
   */
  notifications?: unknown[];
  admins?: IBackupAdmin[];
  viewers?: IBackupViewer[];
  /** Alertas de CVE (2.0): configuración y componentes confirmados o ignorados (spec 10 §11.3). */
  vulnerabilities?: unknown;
}

/**
 * Snapshot de respaldo persistido de la configuración de monitores de un Admin.
 */
export interface IBackup {
  id: string;
  userId: string;
  strategy: BackupStrategy;
  payload: IBackupPayload;
  createdAt: Date;
}
