// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { MonitorService } from '../../core/services/monitor.service';
import { AuthService } from '../../core/services/auth.service';
import { LanguageService } from '../../core/services/language.service';
import { ThemeService } from '../../core/services/theme.service';
import { VulnerabilityService } from '../../core/services/vulnerability.service';
import { ConfirmModalComponent } from '../../shared/components/confirm-modal';
import { ToastComponent } from '../../shared/components/toast';
import { SecuritySummaryTabComponent } from './security-summary-tab';
import { SecurityFindingsTabComponent } from './security-findings-tab';
import { SecurityInventoryTabComponent } from './security-inventory-tab';
import { SecuritySiteTabComponent } from './security-site-tab';

type SecurityTab = 'summary' | 'findings' | 'inventory' | 'site';

/**
 * Panel "Seguridad" (/security, spec 11 §9): solo accesible para Admin (D8).
 * Separa el inventario de software y hallazgos CVE del dashboard de disponibilidad (D11).
 */
@Component({
  selector: 'app-security',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    ConfirmModalComponent,
    ToastComponent,
    SecuritySummaryTabComponent,
    SecurityFindingsTabComponent,
    SecurityInventoryTabComponent,
    SecuritySiteTabComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="min-h-screen bg-zinc-950 text-white flex flex-col font-sans">
      <!-- Navbar -->
      <nav
        class="bg-zinc-900/40 backdrop-blur-md border-b border-zinc-800/80 px-6 py-4 flex items-center justify-between shadow-lg sticky top-0 z-40"
      >
        <div class="flex items-center gap-3">
          <button
            routerLink="/dashboard"
            class="text-zinc-500 hover:text-orange-500 transition-colors"
            [title]="lang.t('settings.backToDashboard')"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              stroke-width="2"
              stroke="currentColor"
              class="w-5 h-5"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                d="M10.5 19.5 3 12m0 0 7.5-7.5M3 12h18"
              />
            </svg>
          </button>
          <img src="logo-azkin.png" alt="Azkin Logo" class="h-6 w-auto" />
          <h1
            class="text-xl font-black text-orange-500 tracking-tight cursor-pointer"
            routerLink="/dashboard"
          >
            Azkin
          </h1>
          <span class="text-zinc-700">/</span>
          <span class="text-zinc-300 font-semibold text-sm">{{ lang.t('security.title') }}</span>
        </div>

        <div class="flex items-center gap-2">
          <button
            (click)="themeService.toggle($event)"
            class="text-zinc-400 hover:text-orange-500 transition-colors p-1.5 rounded-lg border border-zinc-800 bg-zinc-950/40"
            title="Cambiar tema"
          >
            @if (themeService.isLightTheme()) {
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
          >
            {{ lang.currentLang() }}
          </button>
        </div>
      </nav>

      <!-- Header -->
      <div class="border-b border-zinc-800/80 px-6 lg:px-10 pt-8 pb-4 space-y-6">
        <div
          class="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div>
            <h2 class="text-2xl font-extrabold tracking-tight text-white">
              {{ lang.t('security.title') }}
            </h2>
            <p class="text-zinc-500 text-xs mt-1">{{ lang.t('security.subtitle') }}</p>
          </div>
          <div class="flex flex-wrap items-center gap-3">
            @if (vulnService.summary(); as s) {
              @if (!s.enabled) {
                @if (authService.isAdmin()) {
                  <a
                    routerLink="/settings"
                    [queryParams]="{ tab: 'security' }"
                    class="text-left bg-amber-500/10 border border-amber-500/30 hover:border-amber-400 rounded-xl px-4 py-2 text-xs text-amber-300 transition-colors"
                  >
                    {{ lang.t('security.disabledNotice') }}
                  </a>
                } @else {
                  <span
                    class="text-left bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-2 text-xs text-amber-300"
                  >
                    {{ lang.t('security.disabledNotice') }}
                  </span>
                }
              }
            }
            @if (authService.isAdmin()) {
              <a
                routerLink="/settings"
                [queryParams]="{ tab: 'security' }"
                class="px-3.5 py-2 rounded-lg bg-zinc-900/60 border border-zinc-800 hover:border-orange-500/50 text-xs font-bold text-zinc-300 hover:text-white transition-colors"
              >
                {{ lang.t('security.configureInSettings') }}
              </a>
            }
          </div>
        </div>

        <!-- Tabs -->
        <div class="max-w-7xl mx-auto flex flex-wrap gap-2">
          @for (tab of tabs; track tab.id) {
            <button
              type="button"
              (click)="activeTab.set(tab.id)"
              class="px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 border"
              [class]="
                activeTab() === tab.id
                  ? 'bg-orange-600 border-orange-500 text-white shadow-md'
                  : 'bg-zinc-900/40 border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-700'
              "
            >
              <span>{{ lang.t(tab.labelKey) }}</span>
              @if (tab.id === 'findings' && vulnService.openFindingsCount() > 0) {
                <span
                  class="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-rose-500 text-white"
                >
                  {{ vulnService.openFindingsCount() }}
                </span>
              }
            </button>
          }
        </div>
      </div>

      <!-- Content -->
      <main class="flex-1 px-6 lg:px-10 py-8">
        <div class="max-w-7xl mx-auto">
          @switch (activeTab()) {
            @case ('summary') {
              <app-security-summary-tab
                [summary]="vulnService.summary()"
                [readOnly]="!authService.isAdmin()"
                (refreshRequested)="refreshSummary()"
                (openFindings)="activeTab.set('findings')"
              />
            }
            @case ('findings') {
              <app-security-findings-tab
                [scoreThreshold]="vulnService.summary()?.scoreThreshold ?? null"
                [groups]="groupNames()"
                [openCtiUrl]="openCtiUrl()"
                [readOnly]="!authService.isAdmin()"
                [edgeSitesCount]="edgeSitesCount()"
                [edgeProviders]="edgeProviders()"
                (changed)="refreshSummary()"
              />
            }
            @case ('inventory') {
              <app-security-inventory-tab
                [groups]="groupNames()"
                [readOnly]="!authService.isAdmin()"
                [edgeSitesCount]="edgeSitesCount()"
                [edgeProviders]="edgeProviders()"
                (changed)="refreshSummary()"
              />
            }
            @case ('site') {
              <app-security-site-tab
                [scoreThreshold]="vulnService.summary()?.scoreThreshold ?? 0"
                [monitors]="monitorService.monitors()"
                [initialMonitorId]="initialSiteMonitorId()"
                [readOnly]="!authService.isAdmin()"
                (changed)="refreshSummary()"
              />
            }
          }
        </div>
      </main>

      <app-confirm-modal />
      <app-toast />
    </div>
  `,
})
export class SecurityComponent implements OnInit {
  readonly vulnService = inject(VulnerabilityService);
  readonly monitorService = inject(MonitorService);
  readonly authService = inject(AuthService);
  readonly lang = inject(LanguageService);
  readonly themeService = inject(ThemeService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly activeTab = signal<SecurityTab>('summary');
  readonly initialSiteMonitorId = signal<string | null>(null);
  readonly openCtiUrl = signal<string | null>(null);

  readonly tabs: {
    id: SecurityTab;
    labelKey:
      'security.tabSummary' | 'security.tabFindings' | 'security.tabInventory' | 'security.tabSite';
  }[] = [
    { id: 'summary', labelKey: 'security.tabSummary' },
    { id: 'findings', labelKey: 'security.tabFindings' },
    { id: 'inventory', labelKey: 'security.tabInventory' },
    { id: 'site', labelKey: 'security.tabSite' },
  ];

  readonly groupNames = computed(() =>
    [
      ...new Set(
        this.monitorService
          .monitors()
          .map((m) => m.group)
          .filter((g): g is string => Boolean(g)),
      ),
    ].sort(),
  );

  readonly edgeSitesCount = computed(() => {
    const summaryCount = this.vulnService.summary()?.detection?.edgeSitesCount ?? 0;
    const liveCount = this.monitorService
      .monitors()
      .filter((m) => m.isActive && m.type === 'http' && !m.skipCveAnalysis && !!m.edgeProtection)
      .length;
    return Math.max(summaryCount, liveCount);
  });

  readonly edgeProviders = computed(() => {
    const set = new Set<string>(this.vulnService.summary()?.detection?.edgeProviders ?? []);
    for (const m of this.monitorService.monitors()) {
      if (m.isActive && m.type === 'http' && !m.skipCveAnalysis && m.edgeProtection) {
        set.add(m.edgeProtection);
      }
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  });

  ngOnInit(): void {
    // Suscrito, no `snapshot`: un enlace a /security con otros parámetros (o atrás/adelante en
    // el navegador) con la ruta ya activa también cambia de pestaña o de sitio.
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((qp) => {
      const tab = qp.get('tab');
      const monitorId = qp.get('monitorId');
      if (monitorId) {
        this.initialSiteMonitorId.set(monitorId);
        this.activeTab.set('site');
      } else if (tab === 'summary' || tab === 'findings' || tab === 'inventory' || tab === 'site') {
        this.activeTab.set(tab);
      }
    });
    this.refreshAll();
    this.monitorService.loadMonitors().subscribe({ error: () => {} });
  }

  refreshSummary(): void {
    this.vulnService.loadSummary().subscribe({ error: () => {} });
  }

  refreshAll(): void {
    this.refreshSummary();
    if (this.authService.isAdmin()) {
      this.vulnService.getSettings().subscribe({
        next: (s) => this.openCtiUrl.set(s.openCti.enabled ? s.openCti.url : null),
        error: () => {},
      });
    }
  }
}
