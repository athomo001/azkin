// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IVulnerabilitySummary, VulnerabilityService } from '../../core/services/vulnerability.service';
import { ToastService } from '../../core/services/toast.service';
import { LanguageService } from '../../core/services/language.service';
import { extractApiErrorMessage } from '../../core/utils/api-error.util';

@Component({
  selector: 'app-security-summary-tab',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (summary(); as s) {
      <div class="space-y-6">
        @if (!s.smtpConfigured) {
          <div class="bg-rose-500/10 border border-rose-500/30 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p class="text-xs font-bold text-rose-400">SMTP de aplicación no configurado</p>
              <p class="text-[11px] text-zinc-300 mt-0.5">
                Los avisos obligatorios por correo de CVEs críticos no se enviarán hasta configurar el SMTP de aplicación en Configuración → Sistema.
              </p>
            </div>
          </div>
        }

        <!-- KPIs -->
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div class="bg-zinc-900/30 border border-zinc-800/80 rounded-xl p-5">
            <span class="text-[10px] font-bold uppercase tracking-wider text-zinc-500">Hallazgos abiertos</span>
            <p class="text-3xl font-black mt-1" [class]="s.findings.open > 0 ? 'text-rose-400' : 'text-emerald-400'">
              {{ s.findings.open }}
            </p>
            <p class="text-[10px] text-zinc-500 mt-1">
              {{ s.findings.acknowledged }} vistos · {{ s.findings.ignored }} ignorados
            </p>
          </div>
          <div class="bg-zinc-900/30 border border-zinc-800/80 rounded-xl p-5">
            <span class="text-[10px] font-bold uppercase tracking-wider text-zinc-500">Monitores afectados</span>
            <p class="text-3xl font-black text-white mt-1">{{ s.findings.affectedMonitors }}</p>
            <p class="text-[10px] text-zinc-500 mt-1">Con al menos 1 CVE abierto</p>
          </div>
          <div class="bg-zinc-900/30 border border-zinc-800/80 rounded-xl p-5">
            <span class="text-[10px] font-bold uppercase tracking-wider text-zinc-500">En catálogo KEV (CISA)</span>
            <p class="text-3xl font-black mt-1" [class]="s.findings.openKev > 0 ? 'text-amber-400' : 'text-zinc-300'">
              {{ s.findings.openKev }}
            </p>
            <p class="text-[10px] text-zinc-500 mt-1">Explotación activa conocida</p>
          </div>
          <div class="bg-zinc-900/30 border border-zinc-800/80 rounded-xl p-5">
            <span class="text-[10px] font-bold uppercase tracking-wider text-zinc-500">Componentes en inventario</span>
            <p class="text-3xl font-black text-white mt-1">
              {{ s.components.auto + s.components.confirmed }}
            </p>
            <p class="text-[10px] text-zinc-500 mt-1">
              {{ s.components.suggested }} sugerencias · {{ s.components.ignored }} ignorados
            </p>
          </div>
        </div>

        <!-- Estado de tareas y acciones rápidas -->
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div class="bg-zinc-900/20 border border-zinc-800/80 rounded-xl p-5 space-y-3">
            <div class="flex items-center justify-between gap-2">
              <h3 class="text-sm font-bold text-white">Detección de versiones</h3>
              <button
                type="button"
                (click)="onDetectAll()"
                [disabled]="isDetectingAll() || !s.enabled"
                class="px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 hover:border-orange-500/50 text-xs font-bold text-orange-400 disabled:opacity-40 transition-colors"
              >
                {{ isDetectingAll() ? 'Encolando...' : lang.t('security.detectAll') }}
              </button>
            </div>
            <div class="grid grid-cols-2 gap-3 text-xs bg-zinc-950/50 border border-zinc-900 rounded-lg p-3">
              <div>
                <span class="text-[10px] text-zinc-500 uppercase font-bold block">Última detección</span>
                <span class="text-zinc-200 font-mono">{{ formatDate(s.detection.lastRunAt) }}</span>
              </div>
              <div>
                <span class="text-[10px] text-zinc-500 uppercase font-bold block">Próximo turno</span>
                <span class="text-zinc-200 font-mono">{{ formatDate(s.detection.nextRunAt) }}</span>
              </div>
              <div>
                <span class="text-[10px] text-zinc-500 uppercase font-bold block">Sitios programados</span>
                <span class="text-zinc-200">{{ s.detection.monitors }}</span>
              </div>
              <div>
                <span class="text-[10px] text-zinc-500 uppercase font-bold block">Con errores</span>
                <span [class]="s.detection.withErrors > 0 ? 'text-rose-400 font-bold' : 'text-zinc-300'">
                  {{ s.detection.withErrors }}
                </span>
              </div>
            </div>
          </div>

          <div class="bg-zinc-900/20 border border-zinc-800/80 rounded-xl p-5 space-y-3">
            <div class="flex items-center justify-between gap-2">
              <h3 class="text-sm font-bold text-white">Revisión de CVEs</h3>
              <button
                type="button"
                (click)="onSyncNow()"
                [disabled]="isSyncing() || !s.enabled"
                class="px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-xs font-bold text-white disabled:opacity-40 transition-colors"
              >
                {{ isSyncing() ? 'Iniciando...' : lang.t('security.runVulnCheck') }}
              </button>
            </div>
            <div class="grid grid-cols-2 gap-3 text-xs bg-zinc-950/50 border border-zinc-900 rounded-lg p-3">
              <div>
                <span class="text-[10px] text-zinc-500 uppercase font-bold block">Última revisión</span>
                <span class="text-zinc-200 font-mono">{{ formatDate(s.vulnCheck.lastRunAt) }}</span>
              </div>
              <div>
                <span class="text-[10px] text-zinc-500 uppercase font-bold block">Próxima revisión</span>
                <span class="text-zinc-200 font-mono">{{ formatDate(s.vulnCheck.nextRunAt) }}</span>
              </div>
              <div>
                <span class="text-[10px] text-zinc-500 uppercase font-bold block">Destinatarios correo</span>
                <span class="text-zinc-200">{{ s.recipients }}</span>
              </div>
              <div>
                <span class="text-[10px] text-zinc-500 uppercase font-bold block">OpenCTI</span>
                <span class="text-zinc-200">{{ s.openCti.enabled ? 'Activo' : 'Desactivado' }}</span>
              </div>
            </div>
            @if (s.vulnCheck.lastError) {
              <p class="text-[11px] text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2.5">
                Último error NVD: {{ s.vulnCheck.lastError }}
              </p>
            }
          </div>
        </div>

        <!-- Top CVEs abiertos -->
        <div class="bg-zinc-900/20 border border-zinc-800/80 rounded-xl overflow-hidden">
          <div class="px-5 py-4 border-b border-zinc-850 flex items-center justify-between">
            <h3 class="text-sm font-bold text-white">CVEs abiertos más graves</h3>
            <button
              type="button"
              (click)="openFindings.emit()"
              class="text-xs font-bold text-orange-500 hover:text-orange-400 transition-colors"
            >
              Ver todos los hallazgos →
            </button>
          </div>
          @if (s.topOpen.length === 0) {
            <p class="p-6 text-xs text-zinc-500 text-center">No hay hallazgos abiertos.</p>
          } @else {
            <div class="divide-y divide-zinc-850">
              @for (item of s.topOpen; track item.cveId) {
                <div class="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-zinc-900/30 transition-colors">
                  <div class="flex items-center gap-3">
                    <span class="px-2 py-0.5 rounded font-mono font-black bg-rose-500/15 border border-rose-500/40 text-rose-300">
                      {{ item.score.toFixed(1) }}
                    </span>
                    <a
                      [href]="'https://nvd.nist.gov/vuln/detail/' + item.cveId"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="font-mono font-bold text-white hover:text-orange-400 underline-offset-2 hover:underline"
                    >
                      {{ item.cveId }}
                    </a>
                    @if (item.kev) {
                      <span class="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-black uppercase">
                        KEV
                      </span>
                    }
                    @if (item.product) {
                      <span class="text-zinc-400">{{ item.product }}</span>
                    }
                  </div>
                  <span class="text-[11px] text-zinc-400">
                    {{ item.monitors }} monitor(es)
                  </span>
                </div>
              }
            </div>
          }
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
  readonly refreshRequested = output<void>();
  readonly openFindings = output<void>();

  readonly isSyncing = signal(false);
  readonly isDetectingAll = signal(false);

  formatDate(value: string | null | undefined): string {
    if (!value) return '—';
    return new Date(value).toLocaleString();
  }

  onSyncNow(): void {
    this.isSyncing.set(true);
    this.vulnService.syncNow().subscribe({
      next: () => {
        this.isSyncing.set(false);
        this.toast.show('Revisión de CVEs iniciada en segundo plano.');
        this.refreshRequested.emit();
      },
      error: (err) => {
        this.isSyncing.set(false);
        this.toast.show(extractApiErrorMessage(err, 'No se pudo iniciar la revisión de CVEs.'));
      },
    });
  }

  onDetectAll(): void {
    this.isDetectingAll.set(true);
    this.vulnService.detectAll().subscribe({
      next: (res) => {
        this.isDetectingAll.set(false);
        this.toast.show(`${res.monitors} monitor(es) programados para detección inmediata.`);
        this.refreshRequested.emit();
      },
      error: (err) => {
        this.isDetectingAll.set(false);
        this.toast.show(extractApiErrorMessage(err, 'No se pudo programar la detección.'));
      },
    });
  }
}
