// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Component, OnInit, signal, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { LanguageService } from '../../core/services/language.service';
import { SystemService } from '../../core/services/system.service';
import { extractApiErrorMessage } from '../../core/utils/api-error.util';

type ToastType = 'error' | 'success';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  template: `
    <div class="min-h-screen flex items-center justify-center bg-zinc-950 text-white p-6 relative">
      <!-- Selector de Idioma Flotante Superior Derecho -->
      <div class="absolute top-6 right-6">
        <button
          (click)="lang.toggleLanguage()"
          class="text-zinc-400 hover:text-orange-500 transition-colors px-3 py-1.5 rounded-lg border border-zinc-800 bg-zinc-900/40 text-[10px] font-black uppercase tracking-wider"
          [title]="lang.currentLang() === 'es' ? 'Switch to English' : 'Cambiar a Español'"
        >
          {{ lang.currentLang() === 'es' ? 'EN' : 'ES' }}
        </button>
      </div>

      <div class="w-full max-w-md space-y-4">
        <!-- Toast de notificación inline (reemplaza alert()) -->
        @if (toast()) {
          <div
            [class]="toastClass()"
            class="flex items-start gap-3 px-4 py-3 rounded-xl border text-sm font-medium shadow-lg animate-fade-in"
            role="alert"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              stroke-width="2"
              stroke="currentColor"
              class="w-4 h-4 mt-0.5 flex-shrink-0"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                d="M12 9v3.75m9-.75a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 3.75h.008v.008H12v-.008Z"
              />
            </svg>
            <span>{{ toast() }}</span>
          </div>
        }

        <!-- Tarjeta principal glassmorphism -->
        <div
          class="bg-zinc-900/50 backdrop-blur-md border border-zinc-800 rounded-2xl p-8 shadow-2xl"
        >
          <div class="flex items-center gap-3.5 mb-2">
            <img src="logo-azkin.png" alt="Azkin Logo" class="h-10 w-auto" />
            <h2 class="text-3xl font-extrabold tracking-tight text-emerald-500">Azkin</h2>
          </div>
          <p class="text-zinc-400 mb-6 text-sm">{{ lang.t('auth.login.subtitle') }}</p>

          <form (submit)="onSubmit(); $event.preventDefault()" class="space-y-4">
            <div>
              <label
                class="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1"
              >
                {{ lang.t('auth.login.identifier') }}
              </label>
              <input
                type="text"
                name="identifier"
                [(ngModel)]="identifier"
                required
                class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-4 py-2.5 text-white placeholder-zinc-600 focus:outline-none focus:border-emerald-500 transition-colors"
              />
            </div>
            <div>
              <label
                class="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1"
              >
                {{ lang.t('auth.login.password') }}
              </label>
              <div class="relative">
                <input
                  [type]="showPassword() ? 'text' : 'password'"
                  name="password"
                  [(ngModel)]="password"
                  required
                  class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-4 py-2.5 pr-11 text-white placeholder-zinc-600 focus:outline-none focus:border-emerald-500 transition-colors"
                />
                <button
                  type="button"
                  (click)="showPassword.set(!showPassword())"
                  class="absolute inset-y-0 right-0 flex items-center px-3 text-zinc-500 hover:text-zinc-300 transition-colors"
                  [attr.aria-label]="
                    showPassword()
                      ? lang.t('auth.login.hidePassword')
                      : lang.t('auth.login.showPassword')
                  "
                  [title]="
                    showPassword()
                      ? lang.t('auth.login.hidePassword')
                      : lang.t('auth.login.showPassword')
                  "
                >
                  @if (showPassword()) {
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke-width="1.8"
                      stroke="currentColor"
                      class="w-5 h-5"
                    >
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        d="M3.98 8.223A10.477 10.477 0 0 0 1.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0 1 12 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 0 1-4.293 5.774M6.228 6.228 3 3m3.228 3.228 3.65 3.65m7.894 7.894L21 21m-3.228-3.228-3.65-3.65m0 0a3 3 0 1 0-4.243-4.243m4.242 4.242L9.88 9.88"
                      />
                    </svg>
                  } @else {
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke-width="1.8"
                      stroke="currentColor"
                      class="w-5 h-5"
                    >
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z"
                      />
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"
                      />
                    </svg>
                  }
                </button>
              </div>
            </div>

            <button
              type="submit"
              [disabled]="isLoading()"
              class="w-full bg-emerald-600 hover:bg-emerald-500 disabled:bg-emerald-800 disabled:text-zinc-400 font-semibold rounded-lg py-3 mt-4 transition-all shadow-lg hover:shadow-emerald-500/20 active:scale-95 duration-200"
            >
              {{ isLoading() ? lang.t('auth.login.btnLoading') : lang.t('auth.login.btn') }}
            </button>
          </form>

          <p class="text-zinc-500 text-xs text-center mt-4">
            <a routerLink="/forgot-password" class="text-emerald-500 hover:underline">{{
              lang.t('auth.login.forgotPassword')
            }}</a>
          </p>

          @if (canRegister()) {
            <p class="text-zinc-500 text-xs text-center mt-2">
              {{ lang.t('auth.login.noAccount') }}
              <a routerLink="/register" class="text-emerald-500 hover:underline">{{
                lang.t('auth.login.registerHere')
              }}</a>
            </p>
          }
        </div>

        @if (systemService.sponsorVisible()) {
          <a
            [href]="systemService.sponsorUrl"
            target="_blank"
            rel="noopener noreferrer"
            [class]="sponsorCardClass()"
            class="block bg-gradient-to-r from-rose-500/15 via-pink-500/15 to-amber-500/15 border border-pink-500/40 hover:border-pink-400 rounded-2xl shadow-xl shadow-pink-500/10 hover:shadow-pink-500/25 transition-all group"
          >
            <div class="flex items-center justify-between gap-4">
              <div class="flex items-start gap-3">
                <span
                  [class]="sponsorBadgeClass()"
                  class="mt-0.5 flex shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-md shadow-pink-500/30"
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    [class]="sponsorIconClass()"
                    class="animate-pulse"
                  >
                    <path
                      d="m11.645 20.91-.007-.003-.022-.012a15.247 15.247 0 0 1-.383-.218 25.18 25.18 0 0 1-4.244-3.17C4.688 15.36 2.25 12.174 2.25 8.25 2.25 5.322 4.714 3 7.688 3A5.5 5.5 0 0 1 12 5.052 5.5 5.5 0 0 1 16.313 3c2.973 0 5.437 2.322 5.437 5.25 0 3.925-2.438 7.111-4.739 9.256a25.175 25.175 0 0 1-4.244 3.17 15.247 15.247 0 0 1-.383.219l-.022.012-.007.004-.003.001a.752.752 0 0 1-.704 0l-.003-.001Z"
                    />
                  </svg>
                </span>
                <div>
                  <p [class]="sponsorTitleClass()" class="font-extrabold text-white tracking-tight">
                    {{ lang.t('sponsor.loginBannerTitle') }}
                  </p>
                  <p class="text-xs text-zinc-300 mt-0.5">
                    {{ lang.t('sponsor.loginBannerDesc') }}
                  </p>
                </div>
              </div>
              <span
                [class]="sponsorCtaClass()"
                class="shrink-0 rounded-full bg-gradient-to-r from-rose-500 via-pink-500 to-amber-500 text-white font-black tracking-wide shadow-md group-hover:scale-105 transition-transform"
              >
                {{ lang.t('sponsor.cta') }}
              </span>
            </div>
          </a>
        }

        @if (systemService.version()) {
          <p class="text-center text-[10px] text-zinc-700 font-mono">
            v{{ systemService.version() }}
          </p>
        }
        <p
          class="text-center text-[9px] text-zinc-700"
          title="Ver LICENSE.md para el texto completo"
        >
          Protegido bajo SSPL v1 / Licencia Comercial Requerida para Producción
        </p>
      </div>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      @keyframes fade-in {
        from {
          opacity: 0;
          transform: translateY(-6px);
        }
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }
      .animate-fade-in {
        animation: fade-in 0.2s ease-out;
      }
    `,
  ],
})
export class LoginComponent implements OnInit {
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  public readonly lang = inject(LanguageService);
  public readonly systemService = inject(SystemService);

  identifier = '';
  password = '';
  readonly isLoading = signal(false);
  readonly showPassword = signal(false);
  // El CTA de registro solo se muestra mientras no exista ningún admin todavía.
  readonly canRegister = signal(false);

  private static readonly CARD_TIERS = [
    'p-4',
    'p-5',
    'p-6 ring-1 ring-pink-400/50',
    'p-7 ring-2 ring-pink-400/70',
    'p-8 ring-4 ring-amber-400/80',
  ];
  private static readonly BADGE_TIERS = [
    'h-9 w-9',
    'h-10 w-10',
    'h-12 w-12',
    'h-14 w-14',
    'h-16 w-16',
  ];
  private static readonly ICON_TIERS = ['w-5 h-5', 'w-5 h-5', 'w-6 h-6', 'w-7 h-7', 'w-8 h-8'];
  private static readonly TITLE_TIERS = ['text-sm', 'text-base', 'text-base', 'text-lg', 'text-xl'];
  private static readonly CTA_TIERS = [
    'px-3 py-1.5 text-xs',
    'px-4 py-2 text-sm',
    'px-5 py-2.5 text-base',
    'px-6 py-3 text-lg',
    'px-7 py-3.5 text-xl',
  ];

  readonly sponsorCardClass = () =>
    LoginComponent.CARD_TIERS[this.systemService.sponsorScaleLevel()];
  readonly sponsorBadgeClass = () =>
    LoginComponent.BADGE_TIERS[this.systemService.sponsorScaleLevel()];
  readonly sponsorIconClass = () =>
    LoginComponent.ICON_TIERS[this.systemService.sponsorScaleLevel()];
  readonly sponsorTitleClass = () =>
    LoginComponent.TITLE_TIERS[this.systemService.sponsorScaleLevel()];
  readonly sponsorCtaClass = () => LoginComponent.CTA_TIERS[this.systemService.sponsorScaleLevel()];

  ngOnInit(): void {
    this.authService.getBootstrapStatus().subscribe({
      next: (status) => this.canRegister.set(status.canRegister),
      error: () => this.canRegister.set(false),
    });
    this.systemService.loadHealth().subscribe({ error: () => {} });
  }

  // Mensaje del toast activo y su tipo (error | success)
  readonly toast = signal<string | null>(null);
  readonly toastType = signal<ToastType>('error');

  /** Clase CSS del toast según su tipo */
  readonly toastClass = () =>
    this.toastType() === 'error'
      ? 'bg-rose-500/10 border-rose-500/30 text-rose-400'
      : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400';

  /** Muestra un toast y lo descarta automáticamente después de 4 segundos */
  private showToast(message: string, type: ToastType = 'error'): void {
    this.toastType.set(type);
    this.toast.set(message);
    setTimeout(() => this.toast.set(null), 4000);
  }

  onSubmit(): void {
    this.toast.set(null);
    this.isLoading.set(true);
    this.authService.login(this.identifier, this.password).subscribe({
      next: () => {
        this.router.navigate(['/dashboard']);
      },
      error: (err: { status?: number }) => {
        if (err?.status === 0 || (err?.status !== undefined && err.status >= 500)) {
          this.showToast(this.lang.t('auth.login.serverUnavailable'));
        } else if (err?.status === 429) {
          this.showToast(extractApiErrorMessage(err, this.lang.t('auth.login.error')));
        } else {
          this.showToast(this.lang.t('auth.login.error'));
        }
        this.isLoading.set(false);
      },
    });
  }
}
