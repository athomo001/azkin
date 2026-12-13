// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Component, OnInit, signal, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { LanguageService } from '../../core/services/language.service';
import { extractApiErrorMessage } from '../../core/utils/api-error.util';
import { isPasswordStrong } from '../../core/utils/password-policy.util';

@Component({
  selector: 'app-reset-password',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  template: `
    <div class="min-h-screen flex items-center justify-center bg-zinc-950 text-white p-6">
      <div class="w-full max-w-md space-y-4">
        @if (toast()) {
          <div
            [class]="
              toastType() === 'error'
                ? 'bg-rose-500/10 border-rose-500/30 text-rose-400'
                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
            "
            class="flex items-start gap-3 px-4 py-3 rounded-xl border text-sm font-medium shadow-lg animate-fade-in"
            role="alert"
          >
            <span>{{ toast() }}</span>
          </div>
        }

        <div
          class="bg-zinc-900/50 backdrop-blur-md border border-zinc-800 rounded-2xl p-8 shadow-2xl"
        >
          <div class="flex items-center gap-3.5 mb-2">
            <img src="logo-azkin.png" alt="Azkin Logo" class="h-10 w-auto" />
            <h2 class="text-3xl font-extrabold tracking-tight text-emerald-500">Azkin</h2>
          </div>
          <p class="text-zinc-400 mb-6 text-sm">{{ lang.t('auth.resetPassword.subtitle') }}</p>

          @if (!success()) {
            <form (submit)="onSubmit(); $event.preventDefault()" class="space-y-4">
              <div>
                <label
                  class="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1"
                >
                  {{ lang.t('auth.resetPassword.token') }}
                </label>
                <input
                  type="text"
                  name="token"
                  [(ngModel)]="token"
                  required
                  [placeholder]="lang.t('auth.resetPassword.tokenPlaceholder')"
                  class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-4 py-2.5 text-white placeholder-zinc-600 focus:outline-none focus:border-emerald-500 transition-colors font-mono text-sm"
                />
                <p class="text-[11px] text-zinc-500 mt-1">
                  {{ lang.t('auth.resetPassword.tokenHint') }}
                </p>
              </div>
              <div>
                <label
                  class="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1"
                >
                  {{ lang.t('auth.resetPassword.newPassword') }}
                </label>
                <input
                  type="password"
                  name="newPassword"
                  [(ngModel)]="newPassword"
                  required
                  minlength="8"
                  autocomplete="new-password"
                  class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-4 py-2.5 text-white placeholder-zinc-600 focus:outline-none focus:border-emerald-500 transition-colors"
                />
                <p
                  class="text-[11px] mt-1"
                  [class]="newPassword && !passwordIsStrong() ? 'text-rose-400' : 'text-zinc-500'"
                >
                  {{ lang.t('auth.resetPassword.policy') }}
                </p>
              </div>
              <div>
                <label
                  class="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1"
                >
                  {{ lang.t('auth.resetPassword.confirmPassword') }}
                </label>
                <input
                  type="password"
                  name="confirmPassword"
                  [(ngModel)]="confirmPassword"
                  required
                  autocomplete="new-password"
                  class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-4 py-2.5 text-white placeholder-zinc-600 focus:outline-none focus:border-emerald-500 transition-colors"
                />
                @if (confirmPassword && confirmPassword !== newPassword) {
                  <p class="text-[11px] text-rose-400 mt-1">
                    {{ lang.t('auth.resetPassword.mismatch') }}
                  </p>
                }
              </div>
              <button
                type="submit"
                [disabled]="
                  isLoading() || !token || !passwordIsStrong() || confirmPassword !== newPassword
                "
                class="w-full bg-emerald-600 hover:bg-emerald-500 disabled:bg-emerald-800 font-semibold rounded-lg py-3 mt-4 transition-all shadow-lg active:scale-95 duration-200"
              >
                {{
                  isLoading()
                    ? lang.t('auth.resetPassword.btnLoading')
                    : lang.t('auth.resetPassword.btn')
                }}
              </button>
            </form>
          } @else {
            <p class="text-zinc-300 text-sm">{{ lang.t('auth.resetPassword.success') }}</p>
          }

          <p class="text-zinc-500 text-xs text-center mt-6">
            <a routerLink="/login" class="text-emerald-500 hover:underline">{{
              lang.t('auth.forgotPassword.backToLogin')
            }}</a>
          </p>
        </div>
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
export class ResetPasswordComponent implements OnInit {
  private readonly authService = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  public readonly lang = inject(LanguageService);

  token = '';
  newPassword = '';
  confirmPassword = '';
  readonly isLoading = signal(false);
  readonly success = signal(false);
  readonly toast = signal<string | null>(null);
  readonly toastType = signal<'error' | 'success'>('error');

  ngOnInit(): void {
    this.token = this.route.snapshot.queryParamMap.get('token') ?? '';
    if (this.token) {
      // El token ya quedó en memoria; se saca de la URL para que no persista en el
      // historial del navegador mientras siga vigente.
      void this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
    }
  }

  passwordIsStrong(): boolean {
    return isPasswordStrong(this.newPassword);
  }

  onSubmit(): void {
    if (!this.token || !this.passwordIsStrong() || this.confirmPassword !== this.newPassword)
      return;
    this.isLoading.set(true);
    this.authService.resetPassword(this.token, this.newPassword).subscribe({
      next: () => {
        this.isLoading.set(false);
        this.success.set(true);
        setTimeout(() => this.router.navigate(['/login']), 2000);
      },
      error: (err) => {
        this.isLoading.set(false);
        this.toastType.set('error');
        this.toast.set(extractApiErrorMessage(err, this.lang.t('auth.resetPassword.error')));
      },
    });
  }
}
