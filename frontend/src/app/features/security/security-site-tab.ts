// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IMonitor } from '../../core/services/monitor.service';
import {
  ComponentKind,
  IMonitorFingerprint,
  IMonitorInventory,
  VulnerabilityService,
} from '../../core/services/vulnerability.service';
import { ToastService } from '../../core/services/toast.service';
import { LanguageService } from '../../core/services/language.service';
import { extractApiErrorMessage } from '../../core/utils/api-error.util';
import { CdnVulnWarningComponent } from '../../shared/components/cdn-vuln-warning';
import { EdgeProviderIconComponent } from '../dashboard/edge-provider-icon';

@Component({
  selector: 'app-security-site-tab',
  standalone: true,
  imports: [CommonModule, FormsModule, CdnVulnWarningComponent, EdgeProviderIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-6">
      <!-- Selector de monitor y acciones del sitio -->
      <div
        class="bg-zinc-900/20 border border-zinc-800/80 rounded-xl p-5 flex flex-wrap items-end justify-between gap-4"
      >
        <div class="flex-1 min-w-[240px]">
          <label class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1.5"
            >Seleccionar monitor</label
          >
          <select
            [ngModel]="selectedMonitorId()"
            (ngModelChange)="onSelectMonitor($event)"
            class="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
          >
            <option value="">-- Elige un monitor --</option>
            @for (m of monitors(); track m.id) {
              <option [value]="m.id">
                {{ m.name }} ({{ m.type.toUpperCase() }}){{
                  m.skipCveAnalysis ? ' — CVE omitido' : ''
                }}
              </option>
            }
          </select>
        </div>

        @if (selectedMonitorId() && !readOnly()) {
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              (click)="showManualModal.set(true)"
              [disabled]="!!selectedMonitor()?.skipCveAnalysis"
              class="px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 hover:border-orange-500/40 text-xs font-bold text-zinc-200 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              + Alta manual
            </button>
            <button
              type="button"
              (click)="showInheritModal.set(true)"
              [disabled]="!!selectedMonitor()?.skipCveAnalysis"
              class="px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 hover:border-orange-500/40 text-xs font-bold text-zinc-300 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Heredar de otro sitio
            </button>
            <button
              type="button"
              (click)="onDetectNow()"
              [disabled]="isDetecting() || !!selectedMonitor()?.skipCveAnalysis"
              class="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-500 disabled:opacity-40 text-xs font-bold text-white"
            >
              {{ isDetecting() ? 'Detectando...' : lang.t('security.detectSite') }}
            </button>
          </div>
        }
      </div>

      @if (selectedMonitor()?.skipCveAnalysis) {
        <div
          class="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 flex items-center justify-between gap-3"
        >
          <span>
            Este monitor tiene configurado <strong class="font-bold">Omitir análisis CVE</strong>:
            solo se revisa su disponibilidad y no se detectan versiones ni se generan alertas de
            vulnerabilidades.
          </span>
          <span
            class="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-[10px] font-bold uppercase whitespace-nowrap"
          >
            CVE omitido
          </span>
        </div>
      }

      @if (inventory(); as inv) {
        <!-- Estado del fingerprinting -->
        @if (inv.fingerprint; as fp) {
          <div
            class="bg-zinc-900/20 border border-zinc-800/80 rounded-xl p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs"
          >
            <div>
              <span class="text-[10px] text-zinc-500 uppercase font-bold block"
                >Última detección</span
              >
              <span class="text-zinc-200 font-mono">{{
                fp.lastRunAt ? (fp.lastRunAt | date: 'short') : 'Nunca'
              }}</span>
            </div>
            <div>
              <span class="text-[10px] text-zinc-500 uppercase font-bold block">Duración</span>
              <span class="text-zinc-200 font-mono">{{
                fp.lastDurationMs !== null ? fp.lastDurationMs + ' ms' : '—'
              }}</span>
            </div>
            <div>
              <span class="text-[10px] text-zinc-500 uppercase font-bold block">Peticiones</span>
              <span class="text-zinc-200 font-mono">{{ fp.requestsMade }}</span>
            </div>
            <div>
              <span class="text-[10px] text-zinc-500 uppercase font-bold block">Último error</span>
              <span [class]="fp.lastError ? 'text-rose-400' : 'text-zinc-400'">{{
                fp.lastError || 'Ninguno'
              }}</span>
            </div>
          </div>
        }

        @if (selectedMonitor()?.type === 'http' && !selectedMonitor()?.skipCveAnalysis) {
          <app-cdn-vuln-warning
            [provider]="effectiveEdgeProvider(inv)"
            [wafBlocked]="isWafBlocked(inv.fingerprint)"
          />
        }

        <!-- Componentes del sitio con evidencia e historial -->
        <div class="bg-zinc-900/20 border border-zinc-800/80 rounded-xl overflow-hidden">
          <div class="px-5 py-3 border-b border-zinc-850">
            <h3 class="text-sm font-bold text-white">Componentes ({{ inv.components.length }})</h3>
          </div>
          @if (inv.components.length === 0) {
            <p class="p-6 text-xs text-zinc-500 text-center">Sin componentes detectados todavía.</p>
          } @else {
            <div class="divide-y divide-zinc-850">
              @for (c of inv.components; track c.id) {
                <div class="p-4 space-y-2 text-xs">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="font-bold text-white"
                        >{{ c.name }} {{ c.version || '(sin versión)' }}</span
                      >
                      <span
                        class="px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-[10px] font-mono uppercase text-zinc-400"
                      >
                        {{ c.status }}
                      </span>
                      <span class="text-[10px] text-zinc-500 font-mono"
                        >fuente: {{ c.source }}</span
                      >
                      @if (c.versionDrift; as drift) {
                        <span
                          class="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-bold"
                        >
                          Deriva detectada: {{ drift.detectedVersion }}
                        </span>
                      }
                    </div>
                    <code class="text-[10px] font-mono text-zinc-500">{{
                      c.cpe || 'Sin CPE'
                    }}</code>
                  </div>

                  @if (c.evidence.length > 0) {
                    <div class="bg-zinc-950/60 border border-zinc-900 rounded-lg p-2.5 space-y-1">
                      <span class="text-[9px] font-bold text-zinc-500 uppercase block"
                        >Evidencia</span
                      >
                      @for (ev of c.evidence; track $index) {
                        <p class="text-[11px] font-mono text-zinc-300 break-all">
                          [{{ ev.source }}] {{ ev.text }}
                          @if (ev.url) {
                            <span class="text-zinc-500"> ({{ ev.url }})</span>
                          }
                        </p>
                      }
                    </div>
                  }

                  @if (c.versionHistory.length > 0) {
                    <div class="flex flex-wrap gap-1.5 text-[10px] text-zinc-400">
                      <span class="font-bold text-zinc-500">Historial:</span>
                      @for (vh of c.versionHistory; track $index) {
                        <span
                          class="px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-900 font-mono"
                        >
                          {{ vh.version || 'N/D' }} ({{ vh.to | date: 'shortDate' }})
                        </span>
                      }
                    </div>
                  }
                </div>
              }
            </div>
          }
        </div>

        <!-- Hallazgos del sitio -->
        <div class="bg-zinc-900/20 border border-zinc-800/80 rounded-xl overflow-hidden">
          <div
            class="px-5 py-3 border-b border-zinc-850 flex flex-wrap items-center justify-between gap-2"
          >
            <h3 class="text-sm font-bold text-white">
              Hallazgos CVE en este sitio (≥ {{ scoreThreshold().toFixed(1) }}:
              {{ findingsAbove().length }})
            </h3>
            @if (findingsBelow().length > 0) {
              <label class="inline-flex items-center gap-2 text-xs text-zinc-400 cursor-pointer">
                <input
                  type="checkbox"
                  [ngModel]="showBelowThreshold()"
                  (ngModelChange)="showBelowThreshold.set($event)"
                  class="rounded border-zinc-700 bg-zinc-950 text-orange-500 focus:ring-0"
                />
                <span
                  >Mostrar {{ findingsBelow().length }} bajo el umbral (&lt;
                  {{ scoreThreshold().toFixed(1) }})</span
                >
              </label>
            }
          </div>
          @if (visibleFindings().length === 0) {
            <p class="p-6 text-xs text-zinc-500 text-center">
              @if (findingsBelow().length > 0) {
                Sin hallazgos ≥ {{ scoreThreshold().toFixed(1) }} (hay
                {{ findingsBelow().length }} por debajo del umbral).
              } @else if (effectiveEdgeProvider(inv); as edge) {
                <span class="inline-flex flex-wrap items-center justify-center gap-1.5 text-amber-200/95">
                  <span>Sin hallazgos registrados para este monitor, el motivo podría ser un CDN / WAF entremedio</span>
                  <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-zinc-950/90 border border-amber-400/50 font-black text-white">
                    <app-edge-provider-icon [provider]="edge" size="sm" />
                    <span>{{ edge }}</span>
                  </span>
                  <span>el cual oculta versiones o tendría alguna configuración que niega estas solicitudes.</span>
                </span>
              } @else {
                Sin hallazgos registrados para este monitor.
              }
            </p>
          } @else {
            <div class="divide-y divide-zinc-850">
              @for (f of visibleFindings(); track f.id) {
                <div class="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div class="flex items-center gap-2">
                    <span
                      class="px-2 py-0.5 rounded font-mono font-black bg-rose-500/15 border border-rose-500/40 text-rose-300"
                    >
                      {{ f.score.toFixed(1) }}
                    </span>
                    <a
                      [href]="
                        f.cveId.startsWith('EUVD-')
                          ? 'https://euvd.enisa.europa.eu/vulnerability/' + f.cveId
                          : 'https://nvd.nist.gov/vuln/detail/' + f.cveId
                      "
                      target="_blank"
                      rel="noopener noreferrer"
                      class="font-mono font-bold text-white hover:text-orange-400"
                    >
                      {{ f.cveId }}
                    </a>
                    @if (f.euvdId && f.euvdId !== f.cveId) {
                      <a
                        [href]="'https://euvd.enisa.europa.eu/vulnerability/' + f.euvdId"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="px-1.5 py-0.5 rounded bg-sky-500/10 border border-sky-500/30 text-sky-300 text-[10px] font-mono font-bold"
                      >
                        {{ f.euvdId }} ↗
                      </a>
                    }
                    <span class="text-[10px] uppercase font-bold text-zinc-400"
                      >[{{ f.status }}]</span
                    >
                  </div>
                  <span class="text-[11px] text-zinc-400 truncate max-w-md">{{
                    f.description
                  }}</span>
                </div>
              }
            </div>
          }
        </div>
      }
    </div>

    <!-- Modal Alta Manual -->
    @if (showManualModal()) {
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div
          class="absolute inset-0 bg-black/70 backdrop-blur-sm"
          (click)="showManualModal.set(false)"
        ></div>
        <div
          class="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 max-w-md w-full relative z-10 space-y-3 shadow-2xl"
        >
          <h4 class="text-sm font-bold text-white">Alta manual de componente</h4>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-[10px] font-bold text-zinc-400 uppercase mb-1">Tipo</label>
              <select
                [(ngModel)]="manualForm.kind"
                class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white"
              >
                <option value="application">Aplicación</option>
                <option value="library">Librería</option>
                <option value="plugin">Plugin</option>
                <option value="theme">Tema</option>
                <option value="runtime">Runtime</option>
                <option value="os">Sistema Operativo</option>
              </select>
            </div>
            <div>
              <label class="block text-[10px] font-bold text-zinc-400 uppercase mb-1"
                >Nombre visible</label
              >
              <input
                type="text"
                [(ngModel)]="manualForm.name"
                placeholder="nginx"
                class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label class="block text-[10px] font-bold text-zinc-400 uppercase mb-1"
                >Vendor CPE</label
              >
              <input
                type="text"
                [(ngModel)]="manualForm.vendor"
                placeholder="f5"
                class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label class="block text-[10px] font-bold text-zinc-400 uppercase mb-1"
                >Producto CPE</label
              >
              <input
                type="text"
                [(ngModel)]="manualForm.product"
                placeholder="nginx"
                class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white"
              />
            </div>
          </div>
          <div>
            <label class="block text-[10px] font-bold text-zinc-400 uppercase mb-1"
              >Versión exacta</label
            >
            <input
              type="text"
              [(ngModel)]="manualForm.version"
              placeholder="1.24.0"
              class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white"
            />
          </div>
          <div class="flex justify-end gap-2 pt-2">
            <button
              type="button"
              (click)="showManualModal.set(false)"
              class="px-3 py-1.5 rounded-lg border border-zinc-800 text-xs font-semibold text-zinc-400"
            >
              Cancelar
            </button>
            <button
              type="button"
              (click)="submitManual()"
              class="px-4 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-xs font-bold text-white"
            >
              Agregar
            </button>
          </div>
        </div>
      </div>
    }

    <!-- Modal Heredar de otro monitor (§3.3) -->
    @if (showInheritModal()) {
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div
          class="absolute inset-0 bg-black/70 backdrop-blur-sm"
          (click)="showInheritModal.set(false)"
        ></div>
        <div
          class="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 max-w-md w-full relative z-10 space-y-4 shadow-2xl"
        >
          <h4 class="text-sm font-bold text-white">Heredar inventario de otro monitor</h4>
          <p class="text-[11px] text-zinc-400">
            Copia los componentes confirmados o automáticos desde un monitor HTTP del mismo host.
          </p>
          <select
            [(ngModel)]="inheritFromId"
            class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white"
          >
            <option value="">-- Seleccionar origen --</option>
            @for (m of monitors(); track m.id) {
              @if (m.id !== selectedMonitorId()) {
                <option [value]="m.id">{{ m.name }} ({{ m.type.toUpperCase() }})</option>
              }
            }
          </select>
          <div class="flex justify-end gap-2">
            <button
              type="button"
              (click)="showInheritModal.set(false)"
              class="px-3 py-1.5 rounded-lg border border-zinc-800 text-xs font-semibold text-zinc-400"
            >
              Cancelar
            </button>
            <button
              type="button"
              (click)="submitInherit()"
              [disabled]="!inheritFromId"
              class="px-4 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 disabled:opacity-40 text-xs font-bold text-white"
            >
              Copiar componentes
            </button>
          </div>
        </div>
      </div>
    }
  `,
})
export class SecuritySiteTabComponent {
  private readonly vulnService = inject(VulnerabilityService);
  private readonly toast = inject(ToastService);
  readonly lang = inject(LanguageService);

  readonly monitors = input<IMonitor[]>([]);
  readonly scoreThreshold = input<number>(0);
  readonly initialMonitorId = input<string | null>(null);
  readonly readOnly = input<boolean>(false);
  readonly changed = output<void>();

  constructor() {
    // Solo reacciona al deep link (`initialMonitorId`): la selección actual se lee sin
    // seguimiento, si no, elegir otro monitor en el selector volvía a forzar el inicial.
    effect(() => {
      const targetId = this.initialMonitorId();
      untracked(() => {
        if (targetId && this.selectedMonitorId() !== targetId) {
          this.onSelectMonitor(targetId);
        }
      });
    });
  }

  readonly selectedMonitorId = signal<string>('');
  readonly selectedMonitor = computed(
    () => this.monitors().find((m) => m.id === this.selectedMonitorId()) ?? null,
  );
  readonly inventory = signal<IMonitorInventory | null>(null);
  readonly isDetecting = signal(false);
  readonly showBelowThreshold = signal(false);

  readonly findingsAbove = computed(() => {
    const threshold = this.scoreThreshold();
    return (this.inventory()?.findings ?? []).filter((f) => f.score >= threshold);
  });
  readonly findingsBelow = computed(() => {
    const threshold = this.scoreThreshold();
    return (this.inventory()?.findings ?? []).filter((f) => f.score < threshold);
  });
  readonly visibleFindings = computed(() =>
    this.showBelowThreshold() ? (this.inventory()?.findings ?? []) : this.findingsAbove(),
  );

  readonly showManualModal = signal(false);
  manualForm: {
    kind: ComponentKind;
    name: string;
    vendor: string;
    product: string;
    version: string;
  } = { kind: 'application', name: '', vendor: '', product: '', version: '' };

  readonly showInheritModal = signal(false);
  inheritFromId = '';

  onSelectMonitor(id: string): void {
    this.selectedMonitorId.set(id);
    // Nunca mostrar el inventario del monitor anterior mientras llega (o falla) el nuevo.
    this.inventory.set(null);
    if (!id) return;
    this.loadMonitor(id);
  }

  private loadMonitor(id: string): void {
    this.vulnService.getMonitorInventory(id).subscribe({
      next: (inv) => {
        // Una respuesta tardía de un monitor ya deseleccionado no pisa la del actual.
        if (this.selectedMonitorId() === id) this.inventory.set(inv);
      },
      error: (err) => {
        if (this.selectedMonitorId() !== id) return;
        this.inventory.set(null);
        this.toast.show(extractApiErrorMessage(err, 'Error al cargar el sitio.'));
      },
    });
  }

  onDetectNow(): void {
    const id = this.selectedMonitorId();
    if (!id) return;
    this.isDetecting.set(true);
    this.vulnService.detectMonitor(id).subscribe({
      next: (res) => {
        this.isDetecting.set(false);
        this.toast.show(
          res.success
            ? `Detección lista: ${res.inserted} nuevos, ${res.updated} actualizados.`
            : `Error: ${res.error ?? 'fallo de detección'}`,
        );
        this.loadMonitor(id);
        this.changed.emit();
      },
      error: (err) => {
        this.isDetecting.set(false);
        this.toast.show(extractApiErrorMessage(err, 'No se pudo ejecutar la detección.'));
      },
    });
  }

  submitManual(): void {
    const id = this.selectedMonitorId();
    if (
      !id ||
      !this.manualForm.name.trim() ||
      !this.manualForm.product.trim() ||
      !this.manualForm.version.trim()
    ) {
      this.toast.show('Completa nombre, producto y versión.');
      return;
    }
    this.vulnService
      .addManualComponent(id, {
        kind: this.manualForm.kind,
        name: this.manualForm.name.trim(),
        vendor: this.manualForm.vendor.trim() || null,
        product: this.manualForm.product.trim(),
        version: this.manualForm.version.trim(),
        cpe: null,
        matchOs: this.manualForm.kind === 'os',
      })
      .subscribe({
        next: () => {
          this.showManualModal.set(false);
          this.manualForm = { kind: 'application', name: '', vendor: '', product: '', version: '' };
          this.toast.show('Componente manual agregado.');
          this.loadMonitor(id);
          this.changed.emit();
        },
        error: (err) =>
          this.toast.show(extractApiErrorMessage(err, 'Error al agregar componente.')),
      });
  }

  effectiveEdgeProvider(inv: IMonitorInventory): string | null {
    return this.selectedMonitor()?.edgeProtection ?? inv.fingerprint?.lastPlatform ?? null;
  }

  isWafBlocked(fp: IMonitorFingerprint | null): boolean {
    return Boolean(fp?.lastError && /waf|bloqueó|retos|challenge/i.test(fp.lastError));
  }

  submitInherit(): void {
    const id = this.selectedMonitorId();
    if (!id || !this.inheritFromId) return;
    this.vulnService.inheritComponents(id, this.inheritFromId).subscribe({
      next: (res) => {
        this.showInheritModal.set(false);
        this.inheritFromId = '';
        this.toast.show(`Se heredaron ${res.copied} componente(s).`);
        this.loadMonitor(id);
        this.changed.emit();
      },
      error: (err) => this.toast.show(extractApiErrorMessage(err, 'Error al heredar componentes.')),
    });
  }
}
