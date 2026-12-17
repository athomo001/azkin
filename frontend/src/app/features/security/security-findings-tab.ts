// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  CveFindingStatus,
  IFindingView,
  VulnerabilityService,
} from '../../core/services/vulnerability.service';
import { ToastService } from '../../core/services/toast.service';
import { extractApiErrorMessage } from '../../core/utils/api-error.util';
import { cvssBadgeClass, vulnerabilityUrl } from '../../core/utils/cvss.util';
import { CdnVulnWarningComponent } from '../../shared/components/cdn-vuln-warning';

interface GroupedCveFindings {
  cveId: string;
  euvdId: string | null;
  score: number;
  cvssVersion: string;
  scoreSource: string;
  kev: boolean;
  epssScore: number | null;
  backportPossible: boolean;
  description: string;
  productLabel: string;
  items: IFindingView[];
}

@Component({
  selector: 'app-security-findings-tab',
  standalone: true,
  imports: [CommonModule, FormsModule, CdnVulnWarningComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-4">
      <!-- Filtros -->
      <div
        class="bg-zinc-900/20 border border-zinc-800/80 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
      >
        <div>
          <label class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
            >Estado</label
          >
          <select
            [ngModel]="statusFilter()"
            (ngModelChange)="statusFilter.set($event); load()"
            class="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
          >
            <option value="">Todos</option>
            <option value="open">Abiertos (open)</option>
            <option value="acknowledged">Vistos (acknowledged)</option>
            <option value="ignored">Ignorados (ignored)</option>
            <option value="resolved">Resueltos (resolved)</option>
          </select>
        </div>
        <div>
          <label class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
            >Grupo</label
          >
          <select
            [ngModel]="groupFilter()"
            (ngModelChange)="groupFilter.set($event); load()"
            class="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
          >
            <option value="">Todos los grupos</option>
            @for (g of groups(); track g) {
              <option [value]="g">{{ g }}</option>
            }
          </select>
        </div>
        <div>
          <label class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1">
            Score mínimo
            {{
              minScoreFilter() === null && !includeBelowThreshold() && scoreThreshold() !== null
                ? '(umbral: ' + scoreThreshold()!.toFixed(1) + ')'
                : ''
            }}
          </label>
          <input
            type="number"
            min="0"
            max="10"
            step="0.5"
            [ngModel]="minScoreFilter()"
            (ngModelChange)="minScoreFilter.set($event === '' || $event === null ? null : +$event)"
            [placeholder]="
              scoreThreshold() !== null && !includeBelowThreshold()
                ? 'Umbral ' + scoreThreshold()!.toFixed(1)
                : 'Todos'
            "
            class="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-orange-500"
          />
        </div>
        <div class="flex items-center gap-2 pb-2">
          <input
            id="includeBelow"
            type="checkbox"
            [ngModel]="includeBelowThreshold()"
            (ngModelChange)="includeBelowThreshold.set($event)"
            class="rounded border-zinc-800 bg-zinc-950 text-orange-500 focus:ring-0"
          />
          <label for="includeBelow" class="text-xs font-semibold text-zinc-300 cursor-pointer">
            Incluir bajo umbral
          </label>
        </div>
        <div class="flex items-center gap-2 pb-2">
          <input
            id="kevOnly"
            type="checkbox"
            [ngModel]="kevOnly()"
            (ngModelChange)="kevOnly.set($event); load()"
            class="rounded border-zinc-800 bg-zinc-950 text-orange-500 focus:ring-0"
          />
          <label for="kevOnly" class="text-xs font-semibold text-zinc-300 cursor-pointer"
            >Solo en catálogo KEV</label
          >
        </div>
        <div class="text-right">
          <button
            type="button"
            (click)="load()"
            class="px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 hover:border-orange-500/40 text-xs font-bold text-zinc-300"
          >
            Actualizar ({{ visibleCount() }})
          </button>
        </div>
      </div>

      <!-- Advertencia CDN / WAF / Proxy -->
      <app-cdn-vuln-warning
        [edgeSitesCount]="edgeSitesCount()"
        [edgeProviders]="edgeProviders()"
      />

      <!-- Lista agrupada por CVE -->
      @if (isLoading()) {
        <div class="p-8 text-center text-xs text-zinc-500">Cargando hallazgos...</div>
      } @else if (grouped().length === 0) {
        <div
          class="bg-zinc-900/10 border border-zinc-800/80 rounded-xl p-10 text-center text-xs text-zinc-500"
        >
          No se encontraron hallazgos para estos filtros.
        </div>
      } @else {
        <div class="space-y-4">
          @for (group of grouped(); track group.cveId) {
            <div class="bg-zinc-900/20 border border-zinc-800/80 rounded-xl overflow-hidden">
              <div
                class="p-4 border-b border-zinc-850 flex flex-wrap items-start justify-between gap-3"
              >
                <div class="space-y-1 max-w-3xl">
                  <div class="flex flex-wrap items-center gap-2">
                    <span
                      class="px-2 py-0.5 rounded font-mono text-xs font-black border"
                      [class]="cvssBadgeClass(group.score)"
                    >
                      CVSS {{ group.score.toFixed(1) }} (v{{ group.cvssVersion }})
                    </span>
                    <span class="font-mono text-sm font-black text-white">{{ group.cveId }}</span>
                    @if (group.euvdId && group.euvdId !== group.cveId) {
                      <a
                        [href]="vulnerabilityUrl(group.euvdId)"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="px-2 py-0.5 rounded bg-sky-500/10 border border-sky-500/30 text-sky-300 hover:border-sky-400 text-[10px] font-mono font-bold"
                        title="Identificador europeo ENISA EUVD"
                      >
                        {{ group.euvdId }} ↗
                      </a>
                    }
                    @if (group.kev) {
                      <span
                        class="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-black uppercase"
                      >
                        KEV
                      </span>
                    }
                    @if (group.epssScore !== null) {
                      <span
                        class="px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-zinc-300 text-[10px] font-mono"
                      >
                        EPSS {{ (group.epssScore * 100).toFixed(1) }}%
                      </span>
                    }
                    @if (group.backportPossible) {
                      <span
                        class="px-2 py-0.5 rounded bg-sky-500/10 border border-sky-500/30 text-sky-300 text-[10px] font-bold"
                      >
                        Posible backport
                      </span>
                    }
                    @if (group.productLabel) {
                      <span class="text-xs text-orange-400 font-semibold">{{
                        group.productLabel
                      }}</span>
                    }
                  </div>
                  @if (group.description) {
                    <p class="text-[11px] text-zinc-400 leading-relaxed">{{ group.description }}</p>
                  }
                </div>
                <div class="flex items-center gap-2 shrink-0 text-xs">
                  <a
                    [href]="vulnerabilityUrl(group.cveId)"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="px-2.5 py-1 rounded-lg bg-zinc-950 border border-zinc-800 hover:border-orange-500/50 text-zinc-300 font-semibold"
                  >
                    {{ group.cveId.startsWith('EUVD-') ? 'EUVD ↗' : 'NVD ↗' }}
                  </a>
                  @if (group.euvdId && group.euvdId !== group.cveId) {
                    <a
                      [href]="vulnerabilityUrl(group.euvdId)"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="px-2.5 py-1 rounded-lg bg-zinc-950 border border-zinc-800 hover:border-sky-500/50 text-sky-300 font-semibold"
                    >
                      EUVD ↗
                    </a>
                  }
                  @if (openCtiSearchUrl(group.cveId); as ctiUrl) {
                    <a
                      [href]="ctiUrl"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="px-2.5 py-1 rounded-lg bg-zinc-950 border border-zinc-800 hover:border-orange-500/50 text-zinc-300 font-semibold"
                    >
                      OpenCTI ↗
                    </a>
                  }
                </div>
              </div>

              <div class="divide-y divide-zinc-850">
                @for (f of group.items; track f.id) {
                  <div class="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="font-bold text-zinc-200">{{
                        f.monitorName || f.monitorId
                      }}</span>
                      @if (f.monitorGroup) {
                        <span class="text-[10px] text-zinc-500 font-mono"
                          >[{{ f.monitorGroup }}]</span
                        >
                      }
                      <span
                        [class]="statusBadgeClass(f.status)"
                        class="px-2 py-0.5 rounded text-[10px] font-bold uppercase"
                      >
                        {{ f.status }}
                      </span>
                      @if (f.statusReason) {
                        <span class="text-[11px] text-zinc-400 italic">"{{ f.statusReason }}"</span>
                      }
                    </div>
                    @if (!readOnly()) {
                      <div class="flex items-center gap-2 text-[11px] font-bold">
                        @if (f.status !== 'acknowledged' && f.status !== 'resolved') {
                          <button
                            type="button"
                            (click)="changeStatus(f, 'acknowledged')"
                            class="px-2.5 py-1 rounded border border-zinc-800 hover:border-amber-500/50 text-amber-400 transition-colors"
                          >
                            Marcar visto
                          </button>
                        }
                        @if (f.status !== 'ignored' && f.status !== 'resolved') {
                          <button
                            type="button"
                            (click)="startIgnore(f)"
                            class="px-2.5 py-1 rounded border border-zinc-800 hover:border-zinc-600 text-zinc-400 transition-colors"
                          >
                            Ignorar
                          </button>
                        }
                        @if (f.status === 'acknowledged' || f.status === 'ignored') {
                          <button
                            type="button"
                            (click)="changeStatus(f, 'open')"
                            class="px-2.5 py-1 rounded border border-zinc-800 hover:border-rose-500/50 text-rose-400 transition-colors"
                          >
                            Reabrir
                          </button>
                        }
                      </div>
                    }
                  </div>
                }
              </div>
            </div>
          }
        </div>
      }
    </div>

    <!-- Modal para motivo al ignorar un hallazgo (§5.3: obligatorio) -->
    @if (ignoringTarget(); as target) {
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div
          class="absolute inset-0 bg-black/70 backdrop-blur-sm"
          (click)="ignoringTarget.set(null)"
        ></div>
        <div
          class="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 max-w-md w-full relative z-10 space-y-4 shadow-2xl"
        >
          <h4 class="text-sm font-bold text-white">
            Ignorar {{ target.cveId }} en {{ target.monitorName || target.monitorId }}
          </h4>
          <p class="text-[11px] text-zinc-400">
            Indica el motivo (p. ej. falso positivo por backport o módulo deshabilitado).
          </p>
          <textarea
            rows="3"
            [(ngModel)]="ignoreReason"
            placeholder="Motivo obligatorio..."
            class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
          ></textarea>
          <div class="flex justify-end gap-2">
            <button
              type="button"
              (click)="ignoringTarget.set(null)"
              class="px-3 py-1.5 rounded-lg border border-zinc-800 text-xs font-semibold text-zinc-400 hover:text-white"
            >
              Cancelar
            </button>
            <button
              type="button"
              (click)="confirmIgnore()"
              [disabled]="!ignoreReason.trim()"
              class="px-4 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 disabled:opacity-40 text-xs font-bold text-white"
            >
              Confirmar ignorar
            </button>
          </div>
        </div>
      </div>
    }
  `,
})
export class SecurityFindingsTabComponent {
  private readonly vulnService = inject(VulnerabilityService);
  private readonly toast = inject(ToastService);

  readonly scoreThreshold = input<number | null>(null);
  readonly groups = input<string[]>([]);
  readonly openCtiUrl = input<string | null>(null);
  readonly readOnly = input<boolean>(false);
  readonly edgeSitesCount = input<number>(0);
  readonly edgeProviders = input<string[]>([]);
  readonly changed = output<void>();

  readonly findings = signal<IFindingView[]>([]);
  readonly isLoading = signal(false);

  readonly statusFilter = signal<string>('open');
  readonly groupFilter = signal<string>('');
  readonly minScoreFilter = signal<number | null>(null);
  readonly includeBelowThreshold = signal<boolean>(true);
  readonly kevOnly = signal<boolean>(false);

  readonly effectiveMinScore = computed<number | null>(() => {
    const manual = this.minScoreFilter();
    if (manual !== null) return manual;
    if (this.includeBelowThreshold()) return null;
    return this.scoreThreshold();
  });

  /**
   * Un puntaje mínimo escrito a mano filtra todo. El umbral de las alertas, en cambio, solo oculta
   * los hallazgos abiertos (como en Resumen): los vistos, ignorados o resueltos se ven siempre.
   */
  readonly filteredFindings = computed(() => {
    const list = this.findings();
    const manual = this.minScoreFilter();
    if (manual !== null) return list.filter((f) => f.score >= manual);
    const threshold = this.effectiveMinScore();
    if (threshold === null) return list;
    return list.filter((f) => f.status !== 'open' || f.score >= threshold);
  });

  readonly cvssBadgeClass = cvssBadgeClass;
  readonly vulnerabilityUrl = vulnerabilityUrl;

  readonly visibleCount = computed(() => this.filteredFindings().length);

  readonly ignoringTarget = signal<IFindingView | null>(null);
  ignoreReason = '';

  readonly grouped = computed<GroupedCveFindings[]>(() => {
    const map = new Map<string, GroupedCveFindings>();
    for (const f of this.filteredFindings()) {
      const existing = map.get(f.cveId);
      const prod = f.componentName
        ? `${f.componentName}${f.componentVersion ? ' ' + f.componentVersion : ''}`
        : '';
      if (!existing) {
        map.set(f.cveId, {
          cveId: f.cveId,
          euvdId: f.euvdId && f.euvdId !== f.cveId ? f.euvdId : null,
          score: f.score,
          cvssVersion: f.cvssVersion,
          scoreSource: f.scoreSource,
          kev: f.kev,
          epssScore: f.epssScore,
          backportPossible: f.backportPossible,
          description: f.description,
          productLabel: prod,
          items: [f],
        });
      } else {
        existing.score = Math.max(existing.score, f.score);
        if (!existing.euvdId && f.euvdId && f.euvdId !== f.cveId) existing.euvdId = f.euvdId;
        existing.kev = existing.kev || f.kev;
        existing.backportPossible = existing.backportPossible || f.backportPossible;
        if (!existing.productLabel && prod) existing.productLabel = prod;
        existing.items.push(f);
      }
    }
    return [...map.values()].sort((a, b) => b.score - a.score);
  });

  constructor() {
    this.load();
  }

  load(): void {
    this.isLoading.set(true);
    const status = this.statusFilter();
    this.vulnService
      .getFindings({
        status: status ? [status as CveFindingStatus] : undefined,
        group: this.groupFilter() || undefined,
        kev: this.kevOnly() ? true : undefined,
      })
      .subscribe({
        next: (list) => {
          this.findings.set(list);
          this.isLoading.set(false);
        },
        error: (err) => {
          this.isLoading.set(false);
          this.toast.show(extractApiErrorMessage(err, 'Error al cargar los hallazgos.'));
        },
      });
  }

  openCtiSearchUrl(cveId: string): string | null {
    const base = this.openCtiUrl();
    if (!base) return null;
    try {
      const url = new URL(base);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
      return `${url.origin}/dashboard/search/knowledge/${encodeURIComponent(cveId)}`;
    } catch {
      return null;
    }
  }

  statusBadgeClass(status: CveFindingStatus): string {
    switch (status) {
      case 'open':
        return 'bg-rose-500/15 border border-rose-500/40 text-rose-300';
      case 'acknowledged':
        return 'bg-amber-500/15 border border-amber-500/40 text-amber-300';
      case 'ignored':
        return 'bg-zinc-800 border border-zinc-700 text-zinc-400';
      case 'resolved':
        return 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-300';
    }
  }

  changeStatus(finding: IFindingView, status: 'open' | 'acknowledged'): void {
    this.vulnService.setFindingStatus(finding.id, status, null).subscribe({
      next: () => {
        this.toast.show('Estado del hallazgo actualizado.');
        this.load();
        this.changed.emit();
      },
      error: (err) =>
        this.toast.show(extractApiErrorMessage(err, 'No se pudo actualizar el hallazgo.')),
    });
  }

  startIgnore(finding: IFindingView): void {
    this.ignoreReason = '';
    this.ignoringTarget.set(finding);
  }

  confirmIgnore(): void {
    const target = this.ignoringTarget();
    const reason = this.ignoreReason.trim();
    if (!target || !reason) return;
    this.vulnService.setFindingStatus(target.id, 'ignored', reason).subscribe({
      next: () => {
        this.ignoringTarget.set(null);
        this.toast.show('Hallazgo marcado como ignorado.');
        this.load();
        this.changed.emit();
      },
      error: (err) =>
        this.toast.show(extractApiErrorMessage(err, 'No se pudo ignorar el hallazgo.')),
    });
  }
}
