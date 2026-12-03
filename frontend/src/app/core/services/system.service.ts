// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, tap } from 'rxjs';

export interface IHealthStatus {
  status: string;
  version: string;
  uptimeSeconds: number;
}

export interface ISponsorStatus {
  visible: boolean;
  failedAttempts?: number;
}

export interface IInstanceIdentityResponse {
  instanceId: string;
  sponsorUnlocked: boolean;
  unlockedAt: string | null;
}

export const AZKIN_SPONSOR_URL = 'https://github.com/sponsors/athomo001';
const MAX_SPONSOR_SCALE_LEVEL = 4;

@Injectable({ providedIn: 'root' })
export class SystemService {
  private readonly http = inject(HttpClient);
  private sponsorStatusRequested = false;

  readonly sponsorUrl = AZKIN_SPONSOR_URL;
  readonly version = signal<string | null>(null);
  readonly sponsorVisible = signal<boolean>(false);
  readonly sponsorFailedAttempts = signal<number>(0);
  readonly sponsorScaleLevel = computed(() =>
    Math.min(MAX_SPONSOR_SCALE_LEVEL, Math.max(0, Math.floor(this.sponsorFailedAttempts()))),
  );

  loadHealth() {
    return this.http.get<IHealthStatus>('/health').pipe(
      tap((health) => this.version.set(health.version))
    );
  }

  ensureSponsorStatusLoaded(): void {
    if (this.sponsorStatusRequested) return;
    this.sponsorStatusRequested = true;
    this.http.get<ISponsorStatus>('/api/v1/system/sponsor-status').subscribe({
      next: (status) => {
        const visible = Boolean(status.visible);
        this.sponsorVisible.set(visible);
        this.sponsorFailedAttempts.set(visible ? Number(status.failedAttempts ?? 0) : 0);
      },
      error: () => {
        // Permite reintentar en la siguiente navegación y muestra el enlace en tamaño normal por defecto.
        this.sponsorStatusRequested = false;
        this.sponsorVisible.set(true);
        this.sponsorFailedAttempts.set(0);
      },
    });
  }

  getInstanceIdentity(): Observable<IInstanceIdentityResponse> {
    return this.http.get<IInstanceIdentityResponse>('/api/v1/system/instance-identity');
  }
}
