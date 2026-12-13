// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Component, inject, input, output, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterModule } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { LanguageService } from '../../core/services/language.service';
import { ThemeService } from '../../core/services/theme.service';
import { ThemeModeSummary } from '../../core/services/theme-mode.service';
import { SystemService } from '../../core/services/system.service';
import { VulnerabilityService } from '../../core/services/vulnerability.service';
import { DnsToolsModalComponent } from './dns-tools-modal';

/**
 * Navbar del dashboard: logo (vuelve a Quick Stats), tema/idioma, info de usuario, selector de
 * Modo Temático, link a settings/perfil, logout. Extraido de dashboard.ts.
 *
 * El estado del modo temático activo vive completo en `ThemeModeService` (ver
 * spec/07-modos-tematicos.md) — este componente solo recibe `activeModeId`/`availableModes` como
 * inputs y emite la intención de cambiarlo vía `selectMode`, igual que el resto de los toggles de
 * este navbar (tema/idioma).
 */
@Component({
  selector: 'app-dashboard-navbar',
  standalone: true,
  imports: [CommonModule, RouterModule, DnsToolsModalComponent],
  template: `
    <nav
      class="bg-zinc-900/50 backdrop-blur-md border-b border-zinc-800 px-6 py-3 flex items-center justify-between shadow-lg sticky top-0 z-40"
    >
      <div class="flex items-center space-x-3">
        <img src="logo-azkin.png" alt="Azkin Logo" class="h-6 w-auto" />
        <h1
          class="text-2xl font-black text-orange-500 tracking-tight cursor-pointer hover:opacity-85 transition-opacity"
          (click)="logoClick.emit()"
        >
          Azkin
        </h1>
        <span
          class="text-xs text-zinc-500 border border-zinc-800 px-2 py-0.5 rounded bg-zinc-900/80"
          >PROD</span
        >
      </div>
      <div class="flex flex-wrap items-center gap-4 lg:gap-6">
        @if (systemService.sponsorVisible()) {
          <a
            [href]="systemService.sponsorUrl"
            target="_blank"
            rel="noopener noreferrer"
            [title]="lang.t('sponsor.tooltip')"
            [class]="sponsorButtonClass()"
            class="inline-flex items-center rounded-full bg-gradient-to-r from-rose-500 via-pink-500 to-amber-500 text-white font-extrabold tracking-wide shadow-lg shadow-pink-500/30 hover:shadow-pink-500/50 hover:scale-[1.03] active:scale-95 transition-all"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="currentColor"
              [class]="sponsorIconClass()"
              class="animate-pulse shrink-0"
            >
              <path
                d="m11.645 20.91-.007-.003-.022-.012a15.247 15.247 0 0 1-.383-.218 25.18 25.18 0 0 1-4.244-3.17C4.688 15.36 2.25 12.174 2.25 8.25 2.25 5.322 4.714 3 7.688 3A5.5 5.5 0 0 1 12 5.052 5.5 5.5 0 0 1 16.313 3c2.973 0 5.437 2.322 5.437 5.25 0 3.925-2.438 7.111-4.739 9.256a25.175 25.175 0 0 1-4.244 3.17 15.247 15.247 0 0 1-.383.219l-.022.012-.007.004-.003.001a.752.752 0 0 1-.704 0l-.003-.001Z"
              />
            </svg>
            <span class="hidden sm:inline">{{ lang.t('sponsor.cta') }}</span>
          </a>
        }
        <button
          (click)="isDnsToolOpen.set(true)"
          class="text-zinc-400 hover:text-orange-500 transition-colors p-1.5 rounded-lg border border-zinc-800 bg-zinc-950/40"
          [title]="lang.t('dnsTool.button')"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            stroke-width="1.5"
            stroke="currentColor"
            class="w-4 h-4"
          >
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              d="M12 21a9.004 9.004 0 0 0 8.716-6.747M12 21a9.004 9.004 0 0 1-8.716-6.747M12 21c2.485 0 4.5-4.03 4.5-9S14.485 3 12 3m0 18c-2.485 0-4.5-4.03-4.5-9S9.515 3 12 3m0 0a8.997 8.997 0 0 1 7.843 4.582M12 3a8.997 8.997 0 0 0-7.843 4.582m15.686 0A11.953 11.953 0 0 1 12 10.5c-2.998 0-5.74-1.1-7.843-2.918m15.686 0A8.959 8.959 0 0 1 21 12c0 .778-.099 1.533-.284 2.253"
            />
          </svg>
        </button>
        <button
          (click)="themeService.toggle($event)"
          class="text-zinc-400 hover:text-orange-500 transition-colors p-1.5 rounded-lg border border-zinc-800 bg-zinc-950/40"
          title="Cambiar tema"
        >
          @if (themeService.isLightTheme()) {
            <!-- Sun Icon -->
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              stroke-width="1.5"
              stroke="currentColor"
              class="w-4 h-4 text-amber-500"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                d="M12 3v2.25m6.364.386-1.591 1.591M21 12h-2.25m-.386 6.364-1.591-1.591M12 18.75V21m-4.773-4.227-1.591 1.591M3 12h2.25m-.386-6.364 1.591 1.591M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9Z"
              />
            </svg>
          } @else {
            <!-- Moon Icon -->
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              stroke-width="1.5"
              stroke="currentColor"
              class="w-4 h-4"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                d="M21.752 15.002A9.72 9.72 0 0 1 18 15.75c-5.385 0-9.75-4.365-9.75-9.75 0-1.33.266-2.597.748-3.752A9.753 9.753 0 0 0 3 11.25C3 16.635 7.365 21 12.75 21a9.753 9.753 0 0 0 9.002-5.998Z"
              />
            </svg>
          }
        </button>
        <button
          (click)="lang.toggleLanguage()"
          class="text-zinc-400 hover:text-orange-500 transition-colors px-2 py-1 rounded-lg border border-zinc-800 bg-zinc-950/40 text-[10px] font-black uppercase tracking-wider"
          [title]="lang.currentLang() === 'es' ? 'Switch to English' : 'Cambiar a Español'"
        >
          {{ lang.currentLang() }}
        </button>
        <div class="flex flex-col text-right">
          <span class="text-xs font-bold text-zinc-300">{{
            authService.currentUser()?.email || authService.currentUser()?.username
          }}</span>
          <span class="text-[10px] text-zinc-500 uppercase tracking-wider">{{
            authService.currentUser()?.role
          }}</span>
        </div>
        <!-- Selector de Modo Temático (ex easter egg NyanCat) — para todos los usuarios -->
        <div class="relative">
          <button
            (click)="isThemeMenuOpen.set(!isThemeMenuOpen())"
            [title]="lang.t('themeMode.button')"
            class="flex items-center justify-center p-1.5 rounded-lg border transition-all text-xs"
            [class]="
              activeModeId()
                ? 'border-orange-500/40 bg-orange-500/10 text-orange-400'
                : 'border-zinc-800 bg-zinc-950/40 text-zinc-500 hover:text-orange-400 hover:border-orange-500/30'
            "
          >
            {{ activeModeEmoji() }}
          </button>
          @if (isThemeMenuOpen()) {
            <!-- Overlay para cerrar el menú al hacer click afuera -->
            <div class="fixed inset-0 z-40" (click)="isThemeMenuOpen.set(false)"></div>
            <div
              class="absolute right-0 mt-2 w-48 bg-zinc-900 border border-zinc-800 rounded-lg shadow-2xl z-50 py-1 animate-fade-in"
            >
              <button
                (click)="onSelectMode(null)"
                class="w-full text-left px-3 py-2 text-xs flex items-center gap-2 transition-colors"
                [class]="
                  activeModeId() === null
                    ? 'bg-orange-500/10 text-orange-400 font-bold'
                    : 'text-zinc-300 hover:bg-zinc-800/60'
                "
              >
                <span class="w-4 text-center">🎭</span>
                <span>{{ lang.t('themeMode.none') }}</span>
              </button>
              @for (mode of availableModes(); track mode.id) {
                <button
                  (click)="onSelectMode(mode.id)"
                  class="w-full text-left px-3 py-2 text-xs flex items-center gap-2 transition-colors"
                  [class]="
                    activeModeId() === mode.id
                      ? 'bg-orange-500/10 text-orange-400 font-bold'
                      : 'text-zinc-300 hover:bg-zinc-800/60'
                  "
                >
                  <span class="w-4 text-center">{{ mode.emoji }}</span>
                  <span>{{ mode.name }}</span>
                </button>
              }
            </div>
          }
        </div>
        @if (authService.isAdmin()) {
          <a
            routerLink="/security"
            class="text-sm font-semibold hover:text-orange-500 transition-colors flex items-center gap-1.5"
            [title]="lang.t('nav.security')"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              stroke-width="1.5"
              stroke="currentColor"
              class="w-4 h-4"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                d="M9 12.75 11.25 15 15 9.75m-3-7.036A11.959 11.959 0 0 1 3.598 6 11.99 11.99 0 0 0 3 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285Z"
              />
            </svg>
            <span>{{ lang.t('nav.security') }}</span>
            @if (vulnService.openFindingsCount() > 0) {
              <span
                class="px-1.5 py-0.5 text-[10px] leading-none font-black rounded-full bg-rose-500 text-white"
              >
                {{ vulnService.openFindingsCount() }}
              </span>
            }
          </a>
          <a
            routerLink="/settings"
            class="text-sm font-semibold hover:text-orange-500 transition-colors flex items-center gap-1.5"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              stroke-width="1.5"
              stroke="currentColor"
              class="w-4 h-4"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.324.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 0 1 1.37.49l1.296 2.247a1.125 1.125 0 0 1-.26 1.43l-1.003.828c-.293.241-.438.613-.43.992a7.723 7.723 0 0 1 0 .255c-.008.378.137.75.43.991l1.004.827c.424.35.534.954.26 1.43l-1.298 2.247a1.125 1.125 0 0 1-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.47 6.47 0 0 1-.22.128c-.331.183-.581.495-.644.869l-.213 1.281c-.09.543-.56.94-1.11.94h-2.594c-.55 0-1.019-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 0 1-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 0 1-1.369-.49l-1.297-2.247a1.125 1.125 0 0 1 .26-1.43l1.004-.827c.292-.24.437-.613.43-.991a6.932 6.932 0 0 1 0-.255c.007-.38-.138-.751-.43-.992l-1.004-.827a1.125 1.125 0 0 1-.26-1.43l1.297-2.247a1.125 1.125 0 0 1 1.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.086.22-.128.332-.183.582-.495.644-.869l.214-1.28Z"
              />
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"
              />
            </svg>
            {{ lang.t('nav.settings') }}
          </a>
        } @else {
          <a
            routerLink="/profile"
            class="text-sm font-semibold hover:text-orange-500 transition-colors flex items-center gap-1.5"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              stroke-width="1.5"
              stroke="currentColor"
              class="w-4 h-4"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                d="M17.982 18.725A7.488 7.488 0 0 0 12 15.75a7.488 7.488 0 0 0-5.982 2.975m11.963 0a9 9 0 1 0-11.963 0m11.963 0A8.966 8.966 0 0 1 12 21a8.966 8.966 0 0 1-5.982-2.275M15 9.75a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"
              />
            </svg>
            Mi Perfil
          </a>
        }
        <button
          (click)="onLogout()"
          class="text-sm font-semibold text-rose-500 hover:text-rose-400 transition-colors flex items-center gap-1.5"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            stroke-width="1.5"
            stroke="currentColor"
            class="w-4 h-4"
          >
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              d="M8.25 9V5.25A2.25 2.25 0 0 1 10.5 3h6a2.25 2.25 0 0 1 2.25 2.25v13.5A2.25 2.25 0 0 1 16.5 21h-6a2.25 2.25 0 0 1-2.25-2.25V15M12 9l3 3m0 0-3 3m3-3H2.25"
            />
          </svg>
          {{ lang.t('nav.logout') }}
        </button>
      </div>
    </nav>

    @if (isDnsToolOpen()) {
      <app-dns-tools-modal (closed)="isDnsToolOpen.set(false)" />
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      @keyframes fade-in {
        from {
          opacity: 0;
          transform: translateY(-4px);
        }
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }
      .animate-fade-in {
        animation: fade-in 0.15s ease-out;
      }
    `,
  ],
})
export class DashboardNavbarComponent {
  readonly authService = inject(AuthService);
  readonly lang = inject(LanguageService);
  readonly themeService = inject(ThemeService);
  readonly systemService = inject(SystemService);
  readonly vulnService = inject(VulnerabilityService);
  private readonly router = inject(Router);

  constructor() {
    if (this.authService.isAdmin()) {
      this.vulnService.ensureSummaryLoaded();
    }
  }

  readonly activeModeId = input.required<string | null>();
  readonly availableModes = input.required<ThemeModeSummary[]>();

  readonly logoClick = output<void>();
  readonly selectMode = output<string | null>();

  readonly isThemeMenuOpen = signal(false);
  readonly isDnsToolOpen = signal(false);

  private static readonly SPONSOR_BUTTON_TIERS = [
    'gap-2 px-3.5 py-1.5 text-xs',
    'gap-2 px-4 py-2 text-sm',
    'gap-2.5 px-5 py-2.5 text-base',
    'gap-3 px-6 py-3 text-lg ring-2 ring-pink-300/70',
    'gap-3.5 px-8 py-4 text-xl ring-4 ring-amber-300/80 shadow-xl shadow-pink-500/60',
  ];

  private static readonly SPONSOR_ICON_TIERS = [
    'w-4 h-4',
    'w-5 h-5',
    'w-5 h-5',
    'w-6 h-6',
    'w-7 h-7',
  ];

  readonly sponsorButtonClass = () =>
    DashboardNavbarComponent.SPONSOR_BUTTON_TIERS[this.systemService.sponsorScaleLevel()];

  readonly sponsorIconClass = () =>
    DashboardNavbarComponent.SPONSOR_ICON_TIERS[this.systemService.sponsorScaleLevel()];

  /** Emoji del botón: el del modo activo, o 🎭 (neutral, D3) si no hay ninguno activo. */
  readonly activeModeEmoji = () => {
    const id = this.activeModeId();
    if (!id) return '🎭';
    return this.availableModes().find((m) => m.id === id)?.emoji ?? '🎭';
  };

  onSelectMode(id: string | null): void {
    this.selectMode.emit(id);
    this.isThemeMenuOpen.set(false);
  }

  onLogout(): void {
    this.authService.logout().subscribe(() => {
      this.router.navigate(['/login']);
    });
  }
}
