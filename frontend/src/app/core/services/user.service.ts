// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, tap } from 'rxjs';

export interface IViewerPermission {
  type: 'all' | 'group' | 'monitor';
  value?: string;
}

export interface IViewer {
  id: string;
  email?: string;
  username?: string;
  role: string;
  adminId?: string;
  permissions: IViewerPermission[];
  isTvSessionEnabled: boolean;
}

export interface IAdmin {
  id: string;
  email: string;
  role: string;
  createdAt: string;
  isBlocked: boolean;
}

@Injectable({ providedIn: 'root' })
export class UserService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = '/api/v1/users';

  // Signal reactivo con el listado de Viewers para la UI
  readonly viewers = signal<IViewer[]>([]);

  /**
   * Carga el listado completo de Viewers asociados al Admin autenticado
   */
  loadViewers(): Observable<IViewer[]> {
    return this.http.get<IViewer[]>(this.apiUrl).pipe(
      tap(data => this.viewers.set(data))
    );
  }

  /**
   * Crea un nuevo Viewer de solo lectura con sus permisos iniciales
   */
  createViewer(viewer: Partial<IViewer> & { password?: string }): Observable<IViewer> {
    return this.http.post<IViewer>(this.apiUrl, viewer).pipe(
      tap(created => this.viewers.update(list => [...list, created]))
    );
  }

  /**
   * Actualiza los permisos granulares y configuración de sesión de un Viewer existente
   */
  updatePermissions(id: string, payload: { permissions: IViewerPermission[]; isTvSessionEnabled?: boolean }): Observable<IViewer> {
    return this.http.put<IViewer>(`${this.apiUrl}/${id}/permissions`, payload).pipe(
      tap(updated => this.viewers.update(list =>
        list.map(v => v.id === id ? updated : v)
      ))
    );
  }

  /**
   * Promueve un Viewer existente a cuenta Administrador global.
   */
  promoteToAdmin(id: string, email?: string): Observable<IAdmin> {
    return this.http
      .post<IAdmin>(`${this.apiUrl}/${id}/promote`, email ? { email } : {})
      .pipe(
        tap((promoted) => {
          this.viewers.update((list) => list.filter((v) => v.id !== id));
          this.admins.update((list) => [...list, promoted]);
        }),
      );
  }

  /**
   * Elimina permanentemente a un Viewer del sistema
   */
  deleteViewer(id: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/${id}`).pipe(
      tap(() => this.viewers.update(list => list.filter(v => v.id !== id)))
    );
  }

  /**
   * Crea una nueva cuenta Admin (acceso global, sin permisos granulares).
   * Solo un Admin autenticado puede invocar este endpoint.
   */
  createAdmin(data: { email: string; password: string }): Observable<{ id: string; email: string; role: string }> {
    return this.http.post<{ id: string; email: string; role: string }>(`${this.apiUrl}/admins`, data);
  }

  // Signal reactivo con el listado de administradores del sistema
  readonly admins = signal<IAdmin[]>([]);

  /**
   * Carga el listado de todas las cuentas Admin del sistema (sin aislamiento por tenant).
   */
  loadAdmins(): Observable<IAdmin[]> {
    return this.http.get<IAdmin[]>(`${this.apiUrl}/admins`).pipe(
      tap(data => this.admins.set(data))
    );
  }

  /**
   * Edita el email de otra cuenta Admin.
   */
  updateAdminEmail(id: string, email: string): Observable<IAdmin> {
    return this.http.put<IAdmin>(`${this.apiUrl}/admins/${id}`, { email }).pipe(
      tap(updated => this.admins.update(list => list.map(a => a.id === id ? updated : a)))
    );
  }

  /**
   * Restablece la contraseña de otra cuenta Admin.
   */
  resetAdminPassword(id: string, newPassword: string): Observable<{ message: string }> {
    return this.http.put<{ message: string }>(`${this.apiUrl}/admins/${id}/password`, { newPassword });
  }

  /**
   * Bloquea o desbloquea otra cuenta Admin (impide su login mientras esté bloqueada).
   */
  toggleAdminBlocked(id: string, isBlocked: boolean): Observable<IAdmin> {
    return this.http.put<IAdmin>(`${this.apiUrl}/admins/${id}/block`, { isBlocked }).pipe(
      tap(updated => this.admins.update(list => list.map(a => a.id === id ? updated : a)))
    );
  }

  /**
   * Elimina permanentemente otra cuenta Admin.
   */
  deleteAdmin(id: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/admins/${id}`).pipe(
      tap(() => this.admins.update(list => list.filter(a => a.id !== id)))
    );
  }
}
