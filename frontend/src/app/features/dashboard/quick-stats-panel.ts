// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { Component, computed, inject, input, output, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { MonitorService } from '../../core/services/monitor.service';
import { LanguageService } from '../../core/services/language.service';
import { AuthService } from '../../core/services/auth.service';
import { VulnerabilityService } from '../../core/services/vulnerability.service';
import { BadgeStatusComponent } from '../../shared/components/badge-status';
import {
  MonitorStatusStr,
  countActiveMonitorsByStatus,
} from '../../core/utils/monitor-status.util';

export interface RecentEvent {
  monitorId: string;
  monitorName: string;
  target: string;
  status: MonitorStatusStr;
  timestamp: string;
  msg?: string | null;
  ping?: number | null;
}

/**
 * Panel de "Quick Stats" general del dashboard — KPIs (UP/DOWN/PENDING/TOTAL), banner de caída
 * global y bitácora de incidentes recientes. Se muestra cuando no hay un monitor ni un grupo
 * seleccionado. Extraido de dashboard.ts.
 *
 * `recentEvents` se recibe como input (en vez de cargarse aquí mismo) porque el shell lo
 * refresca también desde el handler de heartbeats en tiempo real — esa parte permanece en el
 * shell por ahora (ver nota "Fuera de alcance" en ISSUES.md).
 */
@Component({
  selector: 'app-quick-stats-panel',
  standalone: true,
  imports: [CommonModule, RouterModule, BadgeStatusComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-6 flex-1">
      <div>
        <h2 class="text-3xl font-black tracking-tight text-white flex items-center gap-2">
          <span>{{ lang.t('dashboard.title') }}</span>
        </h2>
        <p class="text-xs text-zinc-500 mt-1">{{ lang.t('dashboard.subtitle') }}</p>
      </div>

      <!-- Banner Global de Caída de Red Local (ISP Outage) -->
      @if (isAnyMonitorLocalNetworkDown()) {
        <div
          class="p-4 bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs rounded-2xl flex items-center gap-3 animate-pulse shadow-lg shadow-amber-500/5"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            stroke-width="2"
            stroke="currentColor"
            class="w-5 h-5 shrink-0 text-amber-500"
          >
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z"
            />
          </svg>
          <div>
            <span class="font-bold uppercase tracking-wider text-[10px] text-amber-500 block"
              >Diagnóstico de Servidor</span
            >
            <span class="text-[11px] font-medium leading-relaxed block mt-0.5">{{
              lang.t('dashboard.localOutageBanner')
            }}</span>
          </div>
        </div>
      }

      <!-- Grid de Stats Consolidados -->
      <div
        [class]="
          authService.isAdmin()
            ? 'grid grid-cols-2 lg:grid-cols-6 gap-4'
            : 'grid grid-cols-2 lg:grid-cols-5 gap-4'
        "
      >
        <div
          class="bg-zinc-900/30 border border-zinc-900 p-5 rounded-2xl shadow-xl flex items-center justify-between"
        >
          <div>
            <span class="text-[10px] text-zinc-500 font-black uppercase tracking-wider">{{
              lang.t('dashboard.statUp')
            }}</span>
            <span class="text-3xl font-black text-emerald-500 mt-1 block">{{ activeCount() }}</span>
          </div>
          <span
            class="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-lg shadow-emerald-500/50"
          ></span>
        </div>
        <div
          class="bg-zinc-900/30 border border-zinc-900 p-5 rounded-2xl shadow-xl flex items-center justify-between"
        >
          <div>
            <span class="text-[10px] text-zinc-500 font-black uppercase tracking-wider">{{
              lang.t('dashboard.statDown')
            }}</span>
            <span class="text-3xl font-black text-rose-500 mt-1 block">{{ downCount() }}</span>
          </div>
          <span
            class="w-2.5 h-2.5 rounded-full bg-rose-500 shadow-lg shadow-rose-500/50 animate-pulse"
          ></span>
        </div>
        <div
          class="bg-zinc-900/30 border border-zinc-900 p-5 rounded-2xl shadow-xl flex items-center justify-between"
        >
          <div>
            <span class="text-[10px] text-zinc-500 font-black uppercase tracking-wider"
              >Degradados</span
            >
            <span class="text-3xl font-black text-orange-500 mt-1 block">{{
              degradedCount()
            }}</span>
          </div>
          <span
            class="w-2.5 h-2.5 rounded-full bg-orange-500 shadow-lg shadow-orange-500/50"
          ></span>
        </div>
        <div
          class="bg-zinc-900/30 border border-zinc-900 p-5 rounded-2xl shadow-xl flex items-center justify-between"
        >
          <div>
            <span class="text-[10px] text-zinc-500 font-black uppercase tracking-wider">{{
              lang.t('dashboard.statPending')
            }}</span>
            <span class="text-3xl font-black text-amber-500 mt-1 block">{{ pendingCount() }}</span>
          </div>
          <span class="w-2.5 h-2.5 rounded-full bg-amber-500 shadow-lg shadow-amber-500/50"></span>
        </div>
        <div
          class="bg-zinc-900/30 border border-zinc-900 p-5 rounded-2xl shadow-xl flex items-center justify-between"
        >
          <div>
            <span class="text-[10px] text-zinc-500 font-black uppercase tracking-wider">{{
              lang.t('dashboard.statTotal')
            }}</span>
            <span class="text-3xl font-black text-zinc-400 mt-1 block">{{ totalMonitors() }}</span>
          </div>
          <span class="w-2.5 h-2.5 rounded-full bg-zinc-600 shadow-lg"></span>
        </div>
        @if (authService.isAdmin()) {
          <a
            routerLink="/security"
            class="bg-zinc-900/30 border border-zinc-900 hover:border-rose-500/40 p-5 rounded-2xl shadow-xl flex items-center justify-between transition-all group text-left"
            [title]="lang.t('security.quickStatsLink')"
          >
            <div>
              <span
                class="text-[10px] text-zinc-500 group-hover:text-zinc-300 font-black uppercase tracking-wider transition-colors"
              >
                {{ lang.t('security.quickStatsTitle') }}
              </span>
              <span
                class="text-3xl font-black mt-1 block"
                [class]="vulnService.openFindingsCount() > 0 ? 'text-rose-500' : 'text-emerald-500'"
              >
                {{ vulnService.openFindingsCount() }}
              </span>
              @if ((vulnService.summary()?.findings?.belowThreshold ?? 0) > 0) {
                <span class="text-[10px] text-amber-400/90 font-semibold block mt-0.5">
                  +{{ vulnService.summary()?.findings?.belowThreshold }}
                  {{ lang.t('security.belowThresholdSuffix') }}
                </span>
              }
            </div>
            <span
              class="w-2.5 h-2.5 rounded-full"
              [class]="
                vulnService.openFindingsCount() > 0
                  ? 'bg-rose-500 shadow-lg shadow-rose-500/50 animate-pulse'
                  : 'bg-emerald-500 shadow-lg shadow-emerald-500/50'
              "
            ></span>
          </a>
        }
      </div>

      <!-- Incidencias activas globales (todos los grupos) -->
      <div class="bg-zinc-900/20 border border-zinc-900 rounded-2xl overflow-hidden">
        <div class="px-4 py-3 flex items-center justify-between gap-4 text-left">
          <div>
            <span class="text-xs font-black text-zinc-300 uppercase tracking-wider block"
              >Webs con incidencia ahora</span
            >
            <span class="text-[11px] text-zinc-500 block mt-1">
              {{ incidentSummaryText() }}
            </span>
          </div>
          <div class="flex items-center gap-3 shrink-0">
            <span
              class="px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider border"
              [class.bg-emerald-500/10]="incidentMonitors().length === 0"
              [class.border-emerald-500/20]="incidentMonitors().length === 0"
              [class.text-emerald-400]="incidentMonitors().length === 0"
              [class.bg-rose-500/10]="incidentMonitors().length > 0"
              [class.border-rose-500/20]="incidentMonitors().length > 0"
              [class.text-rose-400]="incidentMonitors().length > 0"
            >
              {{ incidentMonitors().length }} activo(s)
            </span>
          </div>
        </div>

        <div class="px-3 pb-3">
          @if (incidentMonitors().length === 0) {
            <div
              class="rounded-xl border border-emerald-500/15 bg-emerald-500/5 px-3 py-3 text-[11px] text-emerald-300"
            >
              Todo el pool está operativo en este momento.
            </div>
          } @else {
            <div class="space-y-2">
              <div class="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-1.5">
                @for (m of visibleIncidentMonitors(); track m.id) {
                  <button
                    type="button"
                    (click)="selectMonitor.emit(m.id)"
                    [class]="incidentCardClass(m.status)"
                  >
                    <div class="min-w-0">
                      <span [class]="incidentTitleClass()" [title]="m.name || ''">{{
                        m.name || 'Recurso sin nombre'
                      }}</span>
                      @if (!isUltraDenseIncidentList()) {
                        <span [class]="incidentTargetClass()" [title]="m.target || ''">{{
                          m.target || 'Push pasivo'
                        }}</span>
                      }
                    </div>
                  </button>
                }
              </div>
              @if (incidentMonitors().length > visibleIncidentMonitors().length) {
                <div class="text-[10px] text-zinc-500 px-1">
                  Mostrando {{ visibleIncidentMonitors().length }} de
                  {{ incidentMonitors().length }} incidencias activas.
                </div>
              }
            </div>
          }
        </div>
      </div>

      <!-- Tabla de Incidentes/Eventos Recientes -->
      <div class="bg-zinc-900/20 border border-zinc-900/80 rounded-2xl overflow-hidden shadow-2xl">
        <div class="p-4 bg-zinc-900/40 border-b border-zinc-900 flex justify-between items-center">
          <span class="text-xs font-black text-zinc-300 uppercase tracking-wider">{{
            lang.t('dashboard.incidentLog')
          }}</span>
          <button
            (click)="refresh.emit()"
            class="text-[10px] text-zinc-500 hover:text-white font-bold flex items-center gap-1.5 transition-colors"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              stroke-width="2.5"
              stroke="currentColor"
              class="w-3 h-3"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99"
              />
            </svg>
            {{ lang.t('dashboard.refresh') }}
          </button>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left text-xs border-collapse">
            <thead>
              <tr
                class="bg-zinc-950/80 text-zinc-500 border-b border-zinc-900 font-bold uppercase tracking-wider"
              >
                <th class="p-3">{{ lang.t('dashboard.colMonitor') }}</th>
                <th class="p-3">{{ lang.t('dashboard.colStatus') }}</th>
                <th class="p-3">{{ lang.t('dashboard.colDatetime') }}</th>
                <th class="p-3">{{ lang.t('dashboard.colMessage') }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-zinc-900/60">
              @if (recentEvents().length === 0) {
                <tr>
                  <td colspan="4" class="p-8 text-center text-zinc-600 font-semibold">
                    {{ lang.t('dashboard.noEvents') }}
                  </td>
                </tr>
              } @else {
                @for (ev of recentEvents(); track $index) {
                  <tr class="hover:bg-zinc-900/20 transition-colors">
                    <td class="p-3 font-bold text-zinc-200">
                      <span
                        (click)="selectMonitor.emit(ev.monitorId)"
                        class="cursor-pointer hover:underline hover:text-emerald-500"
                        >{{ ev.monitorName }}</span
                      >
                      <span class="text-[10px] text-zinc-500 font-normal block">{{
                        ev.target
                      }}</span>
                    </td>
                    <td class="p-3">
                      <app-badge-status [status]="ev.status"></app-badge-status>
                    </td>
                    <td class="p-3 text-zinc-400 font-medium">
                      {{ ev.timestamp | date: 'HH:mm:ss dd/MM/yyyy' }}
                    </td>
                    <td
                      class="p-3 font-mono text-zinc-500 text-[11px] truncate max-w-xs"
                      [title]="ev.msg || ''"
                    >
                      {{ ev.msg || 'OK' }} ({{ ev.ping !== null ? ev.ping + 'ms' : 'N/A' }})
                    </td>
                  </tr>
                }
              }
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `,
})
export class QuickStatsPanelComponent {
  private readonly RELAXED_INCIDENT_LIMIT = 4;
  private readonly ULTRA_DENSE_INCIDENT_LIMIT = 16;
  private readonly MAX_VISIBLE_INCIDENTS = 24;

  private readonly monitorService = inject(MonitorService);
  public readonly authService = inject(AuthService);
  public readonly vulnService = inject(VulnerabilityService);
  public readonly lang = inject(LanguageService);

  constructor() {
    if (this.authService.isAdmin()) this.vulnService.loadSummary().subscribe({ error: () => {} });
  }

  readonly recentEvents = input.required<RecentEvent[]>();
  readonly refresh = output<void>();
  readonly selectMonitor = output<string>();

  readonly totalMonitors = computed(() => this.monitorService.monitors().length);
  readonly activeCount = computed(
    () => this.monitorService.monitors().filter((m) => m.isActive && !m.debugMode).length,
  );
  readonly downCount = computed(() =>
    countActiveMonitorsByStatus(this.monitorService.monitors(), 'DOWN'),
  );
  readonly degradedCount = computed(() =>
    countActiveMonitorsByStatus(this.monitorService.monitors(), 'DEGRADED'),
  );
  readonly pendingCount = computed(() =>
    countActiveMonitorsByStatus(this.monitorService.monitors(), 'PENDING'),
  );
  readonly isAnyMonitorLocalNetworkDown = computed(() =>
    this.monitorService.monitors().some((m) => m.isActive && !m.debugMode && m.isLocalNetworkDown),
  );
  readonly incidentMonitors = computed(() =>
    this.monitorService
      .monitors()
      .filter(
        (m) =>
          m.isActive &&
          !m.debugMode &&
          (m.status === 'DOWN' || m.status === 'DEGRADED' || m.status === 'PENDING'),
      )
      .sort((a, b) => {
        const aTime = a.lastCheckedAt ? new Date(a.lastCheckedAt).getTime() : 0;
        const bTime = b.lastCheckedAt ? new Date(b.lastCheckedAt).getTime() : 0;
        return bTime - aTime;
      }),
  );
  readonly incidentSummaryText = computed(() => {
    const count = this.incidentMonitors().length;
    if (count === 0) return 'No hay servicios caídos ni degradados en este momento.';
    if (count === 1) return '1 servicio requiere revisión inmediata.';
    return `${count} servicios requieren revisión inmediata.`;
  });
  readonly visibleIncidentMonitors = computed(() =>
    this.incidentMonitors().slice(0, this.MAX_VISIBLE_INCIDENTS),
  );
  readonly isUltraDenseIncidentList = computed(
    () => this.incidentMonitors().length > this.ULTRA_DENSE_INCIDENT_LIMIT,
  );
  readonly isTvRelaxedIncidentList = computed(
    () =>
      this.incidentMonitors().length > 0 &&
      this.incidentMonitors().length <= this.RELAXED_INCIDENT_LIMIT,
  );

  incidentCardClass(status: MonitorStatusStr): string {
    const density = this.isTvRelaxedIncidentList() ? 'px-2.5 py-1.5' : 'px-2 py-1';
    const base = `w-full rounded-lg border ${density} text-left transition-colors`;
    if (status === 'DOWN') return `${base} border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/15`;
    if (status === 'DEGRADED')
      return `${base} border-orange-500/30 bg-orange-500/10 hover:bg-orange-500/15`;
    return `${base} border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/15`;
  }

  incidentTitleClass(): string {
    return this.isTvRelaxedIncidentList()
      ? 'text-sm text-white truncate font-extrabold leading-tight block'
      : 'text-[13px] text-white truncate font-extrabold leading-tight block';
  }

  incidentTargetClass(): string {
    return this.isTvRelaxedIncidentList()
      ? 'text-[11px] text-zinc-300 truncate block'
      : 'text-[10px] text-zinc-400 truncate block';
  }
}
