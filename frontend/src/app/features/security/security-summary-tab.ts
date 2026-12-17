// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import {
  IVulnerabilitySummary,
  VulnerabilityService,
} from '../../core/services/vulnerability.service';
import { ToastService } from '../../core/services/toast.service';
import { LanguageService } from '../../core/services/language.service';
import { extractApiErrorMessage } from '../../core/utils/api-error.util';
import { ConfirmService } from '../../core/services/confirm.service';
import { CdnVulnWarningComponent } from '../../shared/components/cdn-vuln-warning';

/** Cada cuánto se refresca el resumen mientras algo corre, y cuando no. */
const BUSY_REFRESH_SECONDS = 3;
const IDLE_REFRESH_SECONDS = 60;

@Component({
  selector: 'app-security-summary-tab',
  standalone: true,
  imports: [CommonModule, RouterModule, CdnVulnWarningComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    @keyframes azk-indeterminate {
      0% {
        transform: translateX(-100%);
      }
      100% {
        transform: translateX(300%);
      }
    }
    .azk-indeterminate {
      animation: azk-indeterminate 1.4s ease-in-out infinite;
    }
    @keyframes azk-stripes {
      to {
        background-position: 1rem 0;
      }
    }
    .azk-stripes {
      background-image: linear-gradient(
        45deg,
        rgb(255 255 255 / 0.18) 25%,
        transparent 25%,
        transparent 50%,
        rgb(255 255 255 / 0.18) 50%,
        rgb(255 255 255 / 0.18) 75%,
        transparent 75%
      );
      background-size: 1rem 1rem;
      animation: azk-stripes 0.8s linear infinite;
    }
    @media (prefers-reduced-motion: reduce) {
      .azk-indeterminate,
      .azk-stripes {
        animation: none;
      }
    }
  `,
  template: `
    @if (summary(); as s) {
      <div class="space-y-6">
        @if (!readOnly() && !s.smtpConfigured) {
          <div
            class="bg-rose-500/10 border border-rose-500/30 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div>
              <p class="text-xs font-bold text-rose-400">SMTP de aplicación no configurado</p>
              <p class="text-[11px] text-zinc-300 mt-0.5">
                Los avisos obligatorios por correo de CVEs críticos no se enviarán hasta configurar
                el SMTP de aplicación en Configuración → Sistema.
              </p>
            </div>
            <a
              routerLink="/settings"
              [queryParams]="{ tab: 'system' }"
              class="shrink-0 px-3 py-1.5 rounded-lg bg-rose-500/20 border border-rose-500/40 hover:bg-rose-500/30 text-xs font-bold text-rose-200 transition-colors"
            >
              Ir a Sistema →
            </a>
          </div>
        } @else if (readOnly()) {
          <div
            class="bg-zinc-900/40 border border-zinc-800 rounded-xl px-4 py-2.5 text-[11px] text-zinc-400 flex flex-wrap items-center justify-between gap-2"
          >
            <span>
              Vista de solo lectura: muestra únicamente los componentes y vulnerabilidades de los monitores y grupos asignados a tu cuenta ({{ s.detection.monitors }} sitio(s) con análisis CVE activo).
            </span>
            <span class="px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-[10px] font-bold uppercase text-zinc-300">
              Solo lectura
            </span>
          </div>
        }

        <!-- Plantilla reutilizable para las tablas de CVEs -->
        <ng-template #cveTable let-rows>
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse">
              <thead>
                <tr
                  class="border-b border-zinc-850 bg-zinc-950/50 text-[10px] font-black uppercase tracking-wider text-zinc-500"
                >
                  <th class="px-5 py-3">Gravedad / CVSS</th>
                  <th class="px-5 py-3">Identificador</th>
                  <th class="px-5 py-3">Software detectado</th>
                  <th class="px-5 py-3">A quién afecta</th>
                  <th class="px-5 py-3 text-right">Impacto</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-zinc-850 text-xs">
                @for (item of rows; track item.cveId) {
                  <tr class="hover:bg-zinc-900/40 transition-colors">
                    <td class="px-5 py-3.5 whitespace-nowrap">
                      <div class="flex items-center gap-2">
                        <span
                          [class]="scoreBadgeClass(item.score)"
                          class="px-2.5 py-1 rounded-md font-mono font-black text-xs border"
                        >
                          {{ item.score.toFixed(1) }} · {{ severityLabel(item.score) }}
                        </span>
                        @if (item.kev) {
                          <span
                            class="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-black uppercase"
                          >
                            KEV
                          </span>
                        }
                      </div>
                    </td>
                    <td class="px-5 py-3.5 whitespace-nowrap">
                      <div class="flex flex-wrap items-center gap-2">
                        <a
                          [href]="cveDetailUrl(item.cveId)"
                          target="_blank"
                          rel="noopener noreferrer"
                          class="font-mono font-bold text-white hover:text-orange-400 underline-offset-2 hover:underline inline-flex items-center gap-1"
                        >
                          <span>{{ item.cveId }}</span>
                          <span class="text-[10px] text-zinc-500">↗</span>
                        </a>
                        @if (item.euvdId && item.euvdId !== item.cveId) {
                          <a
                            [href]="cveDetailUrl(item.euvdId)"
                            target="_blank"
                            rel="noopener noreferrer"
                            class="px-2 py-0.5 rounded bg-sky-500/10 border border-sky-500/30 text-sky-300 hover:border-sky-400 text-[10px] font-mono font-bold"
                            title="Identificador europeo ENISA EUVD"
                          >
                            {{ item.euvdId }} ↗
                          </a>
                        }
                      </div>
                    </td>
                    <td class="px-5 py-3.5 whitespace-nowrap">
                      @if (item.product) {
                        <span class="font-semibold text-zinc-200">{{ item.product }}</span>
                      } @else {
                        <span class="text-zinc-500">—</span>
                      }
                    </td>
                    <td class="px-5 py-3.5">
                      @if (item.monitorNames && item.monitorNames.length > 0) {
                        <div class="flex flex-wrap gap-1.5">
                          @for (name of item.monitorNames.slice(0, 5); track $index) {
                            <span
                              class="px-2 py-0.5 rounded-md bg-zinc-950 border border-zinc-800 text-zinc-200 text-[11px] font-semibold"
                            >
                              {{ name }}
                            </span>
                          }
                          @if (item.monitorNames.length > 5) {
                            <span
                              class="px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-800 text-zinc-400 text-[11px] font-semibold"
                            >
                              +{{ item.monitorNames.length - 5 }} más
                            </span>
                          }
                        </div>
                      } @else {
                        <span class="text-zinc-500">{{ item.monitors }} monitor(es)</span>
                      }
                    </td>
                    <td
                      class="px-5 py-3.5 text-right whitespace-nowrap text-zinc-400 font-semibold"
                    >
                      {{ item.monitors }} {{ item.monitors === 1 ? 'sitio' : 'sitios' }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </ng-template>

        <app-cdn-vuln-warning
          [edgeSitesCount]="s.detection.edgeSitesCount ?? 0"
          [edgeProviders]="s.detection.edgeProviders ?? []"
        />

        <!-- KPIs ejecutivos para pantalla de PC -->
        <div class="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <div
            class="bg-zinc-900/30 border border-zinc-800/80 rounded-2xl p-5 flex items-center justify-between"
          >
            <div>
              <span class="text-[10px] font-black uppercase tracking-wider text-zinc-500">
                Hallazgos abiertos (≥ {{ s.scoreThreshold.toFixed(1) }})
              </span>
              <p
                class="text-4xl font-black mt-1"
                [class]="s.findings.open > 0 ? 'text-rose-400' : 'text-emerald-400'"
              >
                {{ s.findings.open }}
              </p>
              <p class="text-[11px] text-zinc-400 mt-1.5">
                {{ s.findings.acknowledged }} vistos · {{ s.findings.ignored }} ignorados ·
                {{ s.findings.resolved }} resueltos
              </p>
            </div>
            <span
              class="w-3 h-3 rounded-full shrink-0"
              [class]="
                s.findings.open > 0
                  ? 'bg-rose-500 shadow-lg shadow-rose-500/50 animate-pulse'
                  : 'bg-emerald-500 shadow-lg shadow-emerald-500/50'
              "
            ></span>
          </div>

          <div
            class="bg-zinc-900/30 border border-zinc-800/80 rounded-2xl p-5 flex items-center justify-between"
          >
            <div>
              <span class="text-[10px] font-black uppercase tracking-wider text-zinc-500">
                Bajo el umbral (&lt; {{ s.scoreThreshold.toFixed(1) }})
              </span>
              <p
                class="text-4xl font-black mt-1"
                [class]="s.findings.belowThreshold > 0 ? 'text-amber-400' : 'text-zinc-400'"
              >
                {{ s.findings.belowThreshold }}
              </p>
              <p class="text-[11px] text-zinc-400 mt-1.5">Abiertos por debajo del umbral</p>
            </div>
            <span
              class="w-3 h-3 rounded-full shrink-0"
              [class]="s.findings.belowThreshold > 0 ? 'bg-amber-400/80' : 'bg-zinc-700'"
            ></span>
          </div>

          <div
            class="bg-zinc-900/30 border border-zinc-800/80 rounded-2xl p-5 flex items-center justify-between"
          >
            <div>
              <span class="text-[10px] font-black uppercase tracking-wider text-zinc-500"
                >Sitios afectados</span
              >
              <p
                class="text-4xl font-black mt-1"
                [class]="s.findings.affectedMonitors > 0 ? 'text-orange-400' : 'text-white'"
              >
                {{ s.findings.affectedMonitors }}
              </p>
              <p class="text-[11px] text-zinc-400 mt-1.5">
                Con CVEs ≥ {{ s.scoreThreshold.toFixed(1) }}
              </p>
            </div>
            <span class="w-3 h-3 rounded-full bg-orange-500/80 shrink-0"></span>
          </div>

          <div
            class="bg-zinc-900/30 border border-zinc-800/80 rounded-2xl p-5 flex items-center justify-between"
          >
            <div>
              <span class="text-[10px] font-black uppercase tracking-wider text-zinc-500"
                >En catálogo KEV (CISA)</span
              >
              <p
                class="text-4xl font-black mt-1"
                [class]="s.findings.openKev > 0 ? 'text-amber-400' : 'text-zinc-300'"
              >
                {{ s.findings.openKev }}
              </p>
              <p class="text-[11px] text-zinc-400 mt-1.5">
                Explotación activa ≥ {{ s.scoreThreshold.toFixed(1) }}
              </p>
            </div>
            <span
              class="w-3 h-3 rounded-full shrink-0"
              [class]="
                s.findings.openKev > 0
                  ? 'bg-amber-400 shadow-lg shadow-amber-400/40'
                  : 'bg-zinc-700'
              "
            ></span>
          </div>

          <div
            class="bg-zinc-900/30 border border-zinc-800/80 rounded-2xl p-5 flex items-center justify-between"
          >
            <div>
              <span class="text-[10px] font-black uppercase tracking-wider text-zinc-500"
                >Software en inventario</span
              >
              <p class="text-4xl font-black text-white mt-1">
                {{ s.components.auto + s.components.confirmed }}
              </p>
              <p class="text-[11px] text-zinc-400 mt-1.5">
                {{ s.components.suggested }} sugerencias · {{ s.components.ignored }} ignorados
              </p>
            </div>
            <span class="w-3 h-3 rounded-full bg-sky-500/80 shrink-0"></span>
          </div>
        </div>

        <!-- Tabla 1: CVEs abiertos sobre el umbral configurado -->
        <div class="bg-zinc-900/20 border border-zinc-800/80 rounded-2xl overflow-hidden shadow-xl">
          <div
            class="px-6 py-4 border-b border-zinc-850 flex flex-wrap items-center justify-between gap-3"
          >
            <div>
              <h3 class="text-sm font-black text-white tracking-tight">
                CVEs abiertos más graves (≥ {{ s.scoreThreshold.toFixed(1) }})
              </h3>
              <p class="text-[11px] text-zinc-500 mt-0.5">
                Priorizados por puntuación CVSS que cumplen el umbral configurado en Ajustes.
              </p>
            </div>
            <button
              type="button"
              (click)="openFindings.emit()"
              class="px-3 py-1.5 rounded-lg bg-orange-600/15 border border-orange-500/30 hover:bg-orange-600/25 text-xs font-bold text-orange-400 transition-colors"
            >
              {{ readOnly() ? 'Ver en Hallazgos →' : 'Gestionar en Hallazgos →' }}
            </button>
          </div>

          @if (s.topOpen.length === 0) {
            <div class="p-8 text-center space-y-1">
              <p class="text-sm font-bold text-emerald-400">
                Sin hallazgos abiertos ≥ {{ s.scoreThreshold.toFixed(1) }}
              </p>
              <p class="text-xs text-zinc-500">
                @if (s.findings.belowThreshold > 0) {
                  Hay {{ s.findings.belowThreshold }} hallazgo(s) abierto(s) por debajo del umbral
                  en la tabla inferior.
                } @else {
                  No hay hallazgos abiertos registrados.
                }
              </p>
            </div>
          } @else {
            <ng-container *ngTemplateOutlet="cveTable; context: { $implicit: s.topOpen }" />
          }
        </div>

        <!-- Tabla 2: Todos los CVEs abiertos registrados (incluidos los menores al umbral) -->
        <div class="bg-zinc-900/15 border border-zinc-800/70 rounded-2xl overflow-hidden">
          <div
            class="px-6 py-4 border-b border-zinc-850 flex flex-wrap items-center justify-between gap-3"
          >
            <div>
              <h3 class="text-sm font-bold text-zinc-200 tracking-tight">
                Todos los CVEs abiertos registrados ({{ s.allOpen.length }})
              </h3>
              <p class="text-[11px] text-zinc-500 mt-0.5">
                Listado completo de vulnerabilidades abiertas detectadas, incluidas las menores al
                umbral {{ s.scoreThreshold.toFixed(1) }}.
              </p>
            </div>
          </div>

          @if (s.allOpen.length === 0) {
            <p class="p-8 text-xs text-zinc-500 text-center">
              No hay hallazgos abiertos registrados todavía.
            </p>
          } @else {
            <ng-container *ngTemplateOutlet="cveTable; context: { $implicit: s.allOpen }" />
          }
        </div>

        <!-- Estado operativo de tareas programadas y fuentes -->
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div class="bg-zinc-900/20 border border-zinc-800/80 rounded-2xl p-5 space-y-4">
            <div class="flex items-center justify-between gap-2">
              <div>
                <h3 class="text-sm font-bold text-white">Detección pasiva de software</h3>
                <p class="text-[11px] text-zinc-500">
                  Escaneo programado de cabeceras HTTP, assets JS/CSS y SNMP.
                </p>
              </div>
            </div>

            @if (s.detection.progress; as p) {
              <div
                class="relative overflow-hidden rounded-xl border border-orange-500/40 bg-orange-500/5 px-4 py-3"
                role="status"
              >
                <div class="flex items-center gap-3">
                  <span
                    class="h-5 w-5 shrink-0 rounded-full border-2 border-orange-500/30 border-t-orange-400 animate-spin"
                  ></span>
                  <div class="min-w-0 flex-1">
                    <p class="text-xs font-bold text-orange-300">
                      Revisando sitios… {{ p.done }} de {{ p.total }}
                    </p>
                    <p class="text-[10px] text-zinc-500">
                      Detectando el software de cada sitio; después se cruza con los CVE ·
                      {{ elapsed(p.startedAt) }}
                    </p>
                  </div>
                </div>
                <div class="mt-3 h-1.5 rounded-full bg-zinc-900 overflow-hidden">
                  <div
                    class="h-full rounded-full bg-orange-500 transition-[width] duration-700 azk-stripes"
                    [style.width.%]="p.total ? (p.done / p.total) * 100 : 100"
                  ></div>
                </div>
              </div>
            } @else {
              <button
                type="button"
                (click)="onDetectAll(s)"
                [disabled]="readOnly() || !s.enabled || isDetectingAll() || isBusy(s)"
                class="group w-full flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/50 px-4 py-3 text-left enabled:hover:border-orange-500/50 disabled:opacity-60 transition-colors"
              >
                <div>
                  <span class="block text-[10px] text-zinc-500 uppercase font-bold"
                    >Próxima revisión de sitios</span
                  >
                  @if (s.enabled) {
                    <span class="block text-xl font-black font-mono text-white">{{
                      countdown(s.detection.nextRunAt)
                    }}</span>
                    <span class="block text-[10px] text-zinc-600">{{
                      s.detection.nextRunAt
                        ? 'el siguiente sitio, ' + formatDate(s.detection.nextRunAt)
                        : 'sin sitios HTTP/SNMP para revisar'
                    }}</span>
                  } @else {
                    <span class="block text-xs font-bold text-zinc-400 mt-1"
                      >Alertas de CVE apagadas{{ readOnly() ? '' : ': actívalas en Ajustes → Seguridad (CVE)' }}</span
                    >
                  }
                </div>
                @if (s.enabled && !readOnly()) {
                  <span
                    class="shrink-0 text-[11px] font-bold text-orange-400 group-hover:text-orange-300"
                  >
                    {{ isDetectingAll() ? 'Iniciando…' : 'Forzar ahora →' }}
                  </span>
                }
              </button>
            }
            <div
              class="grid grid-cols-3 gap-3 text-xs bg-zinc-950/50 border border-zinc-900 rounded-xl p-3.5"
            >
              <div>
                <span class="text-[10px] text-zinc-500 uppercase font-bold block"
                  >Última detección</span
                >
                <span class="text-zinc-200 font-mono text-[11px]">{{
                  formatDate(s.detection.lastRunAt)
                }}</span>
              </div>
              <div>
                <span class="text-[10px] text-zinc-500 uppercase font-bold block"
                  >Sitios activos</span
                >
                <span class="text-zinc-200 font-bold">{{ s.detection.monitors }}</span>
              </div>
              <div>
                <span class="text-[10px] text-zinc-500 uppercase font-bold block">Con errores</span>
                <span
                  [class]="
                    s.detection.withErrors > 0
                      ? 'text-rose-400 font-bold'
                      : 'text-emerald-400 font-bold'
                  "
                >
                  {{ s.detection.withErrors }}
                </span>
              </div>
            </div>
          </div>

          <div class="bg-zinc-900/20 border border-zinc-800/80 rounded-2xl p-5 space-y-4">
            <div class="flex items-center justify-between gap-2">
              <div>
                <h3 class="text-sm font-bold text-white">Revisión y cruce de CVEs</h3>
                <p class="text-[11px] text-zinc-500">
                  Modo de fuentes:
                  <span class="text-zinc-300 font-semibold">{{ sourceModeLabel(s) }}</span>
                </p>
              </div>
            </div>

            @if (s.vulnCheck.runningSince) {
              <div
                class="relative overflow-hidden rounded-xl border border-orange-500/40 bg-orange-500/5 px-4 py-3"
                role="status"
              >
                <div class="flex items-center gap-3">
                  <span class="relative flex h-3 w-3 shrink-0">
                    <span
                      class="absolute inline-flex h-full w-full rounded-full bg-orange-400 opacity-75 animate-ping"
                    ></span>
                    <span class="relative inline-flex h-3 w-3 rounded-full bg-orange-500"></span>
                  </span>
                  <div class="min-w-0 flex-1">
                    <p class="text-xs font-bold text-orange-300">
                      Descargando CVEs de {{ sourcesLabel(s) }}…
                    </p>
                    <p class="text-[10px] text-zinc-500">
                      Y cruzándolos con el software detectado ·
                      {{ elapsed(s.vulnCheck.runningSince) }}
                    </p>
                  </div>
                </div>
                <div class="mt-3 h-1.5 rounded-full bg-zinc-900 overflow-hidden">
                  <div class="h-full w-1/3 rounded-full bg-orange-500 azk-indeterminate"></div>
                </div>
              </div>
            } @else {
              <button
                type="button"
                (click)="onSyncNow(s)"
                [disabled]="readOnly() || !s.enabled || isSyncing() || isBusy(s)"
                class="group w-full flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/50 px-4 py-3 text-left enabled:hover:border-orange-500/50 disabled:opacity-60 transition-colors"
              >
                <div>
                  <span class="block text-[10px] text-zinc-500 uppercase font-bold"
                    >Próxima descarga de CVEs</span
                  >
                  @if (s.enabled) {
                    <span class="block text-xl font-black font-mono text-white">{{
                      countdown(s.vulnCheck.nextRunAt)
                    }}</span>
                    <span class="block text-[10px] text-zinc-600"
                      >{{ sourcesLabel(s) }}, {{ formatDate(s.vulnCheck.nextRunAt) }}</span
                    >
                  } @else {
                    <span class="block text-xs font-bold text-zinc-400 mt-1"
                      >Alertas de CVE apagadas{{ readOnly() ? '' : ': actívalas en Ajustes → Seguridad (CVE)' }}</span
                    >
                  }
                </div>
                @if (s.enabled && !readOnly()) {
                  <span
                    class="shrink-0 text-[11px] font-bold text-orange-400 group-hover:text-orange-300"
                  >
                    {{
                      s.detection.progress
                        ? 'Tras revisar los sitios'
                        : isSyncing()
                          ? 'Iniciando…'
                          : 'Forzar ahora →'
                    }}
                  </span>
                }
              </button>
            }
            <div
              class="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs bg-zinc-950/50 border border-zinc-900 rounded-xl p-3.5"
            >
              <div>
                <span class="text-[10px] text-zinc-500 uppercase font-bold block"
                  >Última revisión</span
                >
                <span class="text-zinc-200 font-mono text-[11px]">{{
                  formatDate(s.vulnCheck.lastRunAt)
                }}</span>
              </div>
              @if (!readOnly()) {
                <div>
                  <span class="text-[10px] text-zinc-500 uppercase font-bold block"
                    >Destinatarios</span
                  >
                  <span class="text-zinc-200 font-bold">{{ s.recipients }}</span>
                </div>
              }
              <div>
                <span class="text-[10px] text-zinc-500 uppercase font-bold block">NVD</span>
                <span
                  [class]="
                    s.vulnCheck.nvdEnabled ? 'text-emerald-400 font-semibold' : 'text-zinc-500'
                  "
                >
                  {{
                    s.vulnCheck.nvdEnabled
                      ? 'Activa (' + formatDate(s.vulnCheck.nvdWindowEnd) + ')'
                      : 'Apagada'
                  }}
                </span>
              </div>
              <div>
                <span class="text-[10px] text-zinc-500 uppercase font-bold block">ENISA EUVD</span>
                <span
                  [class]="
                    s.vulnCheck.euvdEnabled ? 'text-emerald-400 font-semibold' : 'text-zinc-500'
                  "
                >
                  {{
                    s.vulnCheck.euvdEnabled
                      ? 'Activa (' + formatDate(s.vulnCheck.euvdWindowEnd) + ')'
                      : 'Apagada'
                  }}
                </span>
              </div>
              <div>
                <span class="text-[10px] text-zinc-500 uppercase font-bold block">OpenCTI</span>
                <span
                  [class]="s.openCti.enabled ? 'text-emerald-400 font-semibold' : 'text-zinc-500'"
                >
                  {{ s.openCti.enabled ? 'Activo' : 'Desactivado' }}
                </span>
              </div>
            </div>
            @if (s.vulnCheck.lastError) {
              <p
                class="text-[11px] text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2.5"
              >
                Último aviso / error de revisión: {{ s.vulnCheck.lastError }}
              </p>
            }
          </div>
        </div>
      </div>
    }
  `,
})
export class SecuritySummaryTabComponent {
  private readonly vulnService = inject(VulnerabilityService);
  private readonly toast = inject(ToastService);
  readonly lang = inject(LanguageService);

  readonly summary = input<IVulnerabilitySummary | null>(null);
  readonly readOnly = input<boolean>(false);
  readonly refreshRequested = output<void>();
  readonly openFindings = output<void>();

  private readonly confirm = inject(ConfirmService);

  readonly isSyncing = signal(false);
  readonly isDetectingAll = signal(false);
  /** Reloj de las cuentas regresivas y del tiempo transcurrido. */
  readonly now = signal(Date.now());
  private ticks = 0;
  private wasChecking = false;

  constructor() {
    const timer = setInterval(() => this.tick(), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));

    // Aviso al terminar la revisión de CVEs (forzada, programada o tras revisar los sitios).
    effect(() => {
      const s = this.summary();
      if (!s) return;
      const checking = !!s.vulnCheck.runningSince;
      untracked(() => {
        if (this.wasChecking && !checking) {
          this.toast.show(
            s.vulnCheck.lastError
              ? `Revisión de CVEs terminada con avisos: ${s.vulnCheck.lastError}`
              : `Revisión de CVEs terminada: ${s.findings.open} hallazgo(s) abiertos ≥ ${s.scoreThreshold}.`,
          );
        }
        this.wasChecking = checking;
      });
    });
  }

  private tick(): void {
    this.now.set(Date.now());
    this.ticks++;
    const s = this.summary();
    const every = s && this.isBusy(s) ? BUSY_REFRESH_SECONDS : IDLE_REFRESH_SECONDS;
    if (this.ticks % every === 0) this.refreshRequested.emit();
  }

  isBusy(s: IVulnerabilitySummary): boolean {
    return !!s.detection.progress || !!s.vulnCheck.runningSince;
  }

  /** Tiempo que falta, en días/horas/minutos. */
  countdown(target: string | null): string {
    if (!target) return '—';
    const ms = new Date(target).getTime() - this.now();
    if (ms < 60_000) return 'menos de 1 min';
    const totalMinutes = Math.floor(ms / 60_000);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (hours >= 24) return `${Math.floor(hours / 24)} d ${hours % 24} h`;
    return hours > 0 ? `${hours} h ${minutes} min` : `${minutes} min`;
  }

  /** Tiempo transcurrido desde `since`, como m:ss. */
  elapsed(since: string): string {
    const seconds = Math.max(0, Math.floor((this.now() - new Date(since).getTime()) / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }

  sourcesLabel(s: IVulnerabilitySummary): string {
    const { nvdEnabled, euvdEnabled } = s.vulnCheck;
    if (nvdEnabled && euvdEnabled) return 'NVD (NIST) y ENISA EUVD';
    if (nvdEnabled) return 'NVD (NIST)';
    if (euvdEnabled) return 'ENISA EUVD';
    return 'ninguna fuente activa';
  }

  formatDate(value: string | null | undefined): string {
    if (!value) return '—';
    return new Date(value).toLocaleString();
  }

  cveDetailUrl(cveId: string): string {
    return cveId.startsWith('EUVD-')
      ? `https://euvd.enisa.europa.eu/vulnerability/${cveId}`
      : `https://nvd.nist.gov/vuln/detail/${cveId}`;
  }

  severityLabel(score: number): string {
    if (score >= 9) return 'CRÍTICO';
    if (score >= 7) return 'ALTO';
    if (score >= 4) return 'MEDIO';
    return 'BAJO';
  }

  scoreBadgeClass(score: number): string {
    if (score >= 9) return 'bg-rose-500/15 border-rose-500/40 text-rose-300';
    if (score >= 7) return 'bg-orange-500/15 border-orange-500/40 text-orange-300';
    if (score >= 4) return 'bg-amber-500/15 border-amber-500/40 text-amber-300';
    return 'bg-sky-500/15 border-sky-500/40 text-sky-300';
  }

  sourceModeLabel(s: IVulnerabilitySummary): string {
    const { nvdEnabled, euvdEnabled, cveSourceMode } = s.vulnCheck;
    if (nvdEnabled && euvdEnabled) {
      return cveSourceMode === 'both' ? 'NVD + EUVD en paralelo' : 'NVD principal + EUVD respaldo';
    }
    if (nvdEnabled) return 'Solo NVD';
    if (euvdEnabled) return 'Solo ENISA EUVD';
    return 'Sin fuente activa';
  }

  onSyncNow(s: IVulnerabilitySummary): void {
    this.confirm.ask(
      '¿Forzar la descarga de CVEs?',
      `Azkin descargará ahora los CVE nuevos o modificados de ${this.sourcesLabel(s)} y los cruzará con el software detectado en tus sitios. La siguiente descarga programada se cuenta desde ésta. Puede tardar unos minutos.`,
      () => this.startSync(),
    );
  }

  private startSync(): void {
    this.isSyncing.set(true);
    this.vulnService.syncNow().subscribe({
      next: () => {
        this.isSyncing.set(false);
        this.toast.show('Descarga de CVEs iniciada.');
        this.refreshRequested.emit();
      },
      error: (err) => {
        this.isSyncing.set(false);
        this.toast.show(extractApiErrorMessage(err, 'No se pudo iniciar la revisión de CVEs.'));
      },
    });
  }

  onDetectAll(s: IVulnerabilitySummary): void {
    this.confirm.ask(
      '¿Forzar la revisión de los sitios?',
      `Azkin revisará ahora ${s.detection.monitors} sitio(s) para detectar su software y después lo cruzará con los CVE descargados. Si alguno tiene CVE, aparecerá en Hallazgos. Puede tardar unos minutos.`,
      () => this.startDetectAll(),
    );
  }

  private startDetectAll(): void {
    this.isDetectingAll.set(true);
    this.vulnService.detectAll().subscribe({
      next: (res) => {
        this.isDetectingAll.set(false);
        this.toast.show(`Revisando ${res.monitors} sitio(s).`);
        this.refreshRequested.emit();
      },
      error: (err) => {
        this.isDetectingAll.set(false);
        this.toast.show(
          extractApiErrorMessage(err, 'No se pudo iniciar la revisión de los sitios.'),
        );
      },
    });
  }
}
