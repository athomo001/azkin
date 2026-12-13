// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IMonitor } from '../../core/services/monitor.service';
import {
  ComponentKind,
  IMonitorInventory,
  VulnerabilityService,
} from '../../core/services/vulnerability.service';
import { ToastService } from '../../core/services/toast.service';
import { LanguageService } from '../../core/services/language.service';
import { extractApiErrorMessage } from '../../core/utils/api-error.util';

@Component({
  selector: 'app-security-site-tab',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-6">
      <!-- Selector de monitor y acciones del sitio -->
      <div class="bg-zinc-900/20 border border-zinc-800/80 rounded-xl p-5 flex flex-wrap items-end justify-between gap-4">
        <div class="flex-1 min-w-[240px]">
          <label class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1.5">Seleccionar monitor</label>
          <select
            [ngModel]="selectedMonitorId()"
            (ngModelChange)="onSelectMonitor($event)"
            class="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
          >
            <option value="">-- Elige un monitor --</option>
            @for (m of monitors(); track m.id) {
              <option [value]="m.id">{{ m.name }} ({{ m.type.toUpperCase() }})</option>
            }
          </select>
        </div>

        @if (selectedMonitorId()) {
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              (click)="showManualModal.set(true)"
              class="px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 hover:border-orange-500/40 text-xs font-bold text-zinc-200"
            >
              + Alta manual
            </button>
            <button
              type="button"
              (click)="showInheritModal.set(true)"
              class="px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 hover:border-orange-500/40 text-xs font-bold text-zinc-300"
            >
              Heredar de otro sitio
            </button>
            <button
              type="button"
              (click)="onDetectNow()"
              [disabled]="isDetecting()"
              class="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-500 disabled:opacity-40 text-xs font-bold text-white"
            >
              {{ isDetecting() ? 'Detectando...' : lang.t('security.detectSite') }}
            </button>
          </div>
        }
      </div>

      @if (inventory(); as inv) {
        <!-- Estado del fingerprinting -->
        @if (inv.fingerprint; as fp) {
          <div class="bg-zinc-900/20 border border-zinc-800/80 rounded-xl p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <span class="text-[10px] text-zinc-500 uppercase font-bold block">Última detección</span>
              <span class="text-zinc-200 font-mono">{{ fp.lastRunAt ? (fp.lastRunAt | date:'short') : 'Nunca' }}</span>
            </div>
            <div>
              <span class="text-[10px] text-zinc-500 uppercase font-bold block">Duración</span>
              <span class="text-zinc-200 font-mono">{{ fp.lastDurationMs !== null ? fp.lastDurationMs + ' ms' : '—' }}</span>
            </div>
            <div>
              <span class="text-[10px] text-zinc-500 uppercase font-bold block">Peticiones</span>
              <span class="text-zinc-200 font-mono">{{ fp.requestsMade }}</span>
            </div>
            <div>
              <span class="text-[10px] text-zinc-500 uppercase font-bold block">Último error</span>
              <span [class]="fp.lastError ? 'text-rose-400' : 'text-zinc-400'">{{ fp.lastError || 'Ninguno' }}</span>
            </div>
          </div>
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
                      <span class="font-bold text-white">{{ c.name }} {{ c.version || '(sin versión)' }}</span>
                      <span class="px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-[10px] font-mono uppercase text-zinc-400">
                        {{ c.status }}
                      </span>
                      <span class="text-[10px] text-zinc-500 font-mono">fuente: {{ c.source }}</span>
                      @if (c.versionDrift; as drift) {
                        <span class="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-bold">
                          Deriva detectada: {{ drift.detectedVersion }}
                        </span>
                      }
                    </div>
                    <code class="text-[10px] font-mono text-zinc-500">{{ c.cpe || 'Sin CPE' }}</code>
                  </div>

                  @if (c.evidence.length > 0) {
                    <div class="bg-zinc-950/60 border border-zinc-900 rounded-lg p-2.5 space-y-1">
                      <span class="text-[9px] font-bold text-zinc-500 uppercase block">Evidencia</span>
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
                        <span class="px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-900 font-mono">
                          {{ vh.version || 'N/D' }} ({{ vh.to | date:'shortDate' }})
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
          <div class="px-5 py-3 border-b border-zinc-850">
            <h3 class="text-sm font-bold text-white">Hallazgos CVE en este sitio ({{ inv.findings.length }})</h3>
          </div>
          @if (inv.findings.length === 0) {
            <p class="p-6 text-xs text-zinc-500 text-center">Sin hallazgos registrados para este monitor.</p>
          } @else {
            <div class="divide-y divide-zinc-850">
              @for (f of inv.findings; track f.id) {
                <div class="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div class="flex items-center gap-2">
                    <span class="px-2 py-0.5 rounded font-mono font-black bg-rose-500/15 border border-rose-500/40 text-rose-300">
                      {{ f.score.toFixed(1) }}
                    </span>
                    <a
                      [href]="'https://nvd.nist.gov/vuln/detail/' + f.cveId"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="font-mono font-bold text-white hover:text-orange-400"
                    >
                      {{ f.cveId }}
                    </a>
                    <span class="text-[10px] uppercase font-bold text-zinc-400">[{{ f.status }}]</span>
                  </div>
                  <span class="text-[11px] text-zinc-400 truncate max-w-md">{{ f.description }}</span>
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
        <div class="absolute inset-0 bg-black/70 backdrop-blur-sm" (click)="showManualModal.set(false)"></div>
        <div class="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 max-w-md w-full relative z-10 space-y-3 shadow-2xl">
          <h4 class="text-sm font-bold text-white">Alta manual de componente</h4>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-[10px] font-bold text-zinc-400 uppercase mb-1">Tipo</label>
              <select [(ngModel)]="manualForm.kind" class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white">
                <option value="application">Aplicación</option>
                <option value="library">Librería</option>
                <option value="plugin">Plugin</option>
                <option value="theme">Tema</option>
                <option value="runtime">Runtime</option>
                <option value="os">Sistema Operativo</option>
              </select>
            </div>
            <div>
              <label class="block text-[10px] font-bold text-zinc-400 uppercase mb-1">Nombre visible</label>
              <input type="text" [(ngModel)]="manualForm.name" placeholder="nginx" class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white" />
            </div>
            <div>
              <label class="block text-[10px] font-bold text-zinc-400 uppercase mb-1">Vendor CPE</label>
              <input type="text" [(ngModel)]="manualForm.vendor" placeholder="f5" class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white" />
            </div>
            <div>
              <label class="block text-[10px] font-bold text-zinc-400 uppercase mb-1">Producto CPE</label>
              <input type="text" [(ngModel)]="manualForm.product" placeholder="nginx" class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white" />
            </div>
          </div>
          <div>
            <label class="block text-[10px] font-bold text-zinc-400 uppercase mb-1">Versión exacta</label>
            <input type="text" [(ngModel)]="manualForm.version" placeholder="1.24.0" class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white" />
          </div>
          <div class="flex justify-end gap-2 pt-2">
            <button type="button" (click)="showManualModal.set(false)" class="px-3 py-1.5 rounded-lg border border-zinc-800 text-xs font-semibold text-zinc-400">Cancelar</button>
            <button type="button" (click)="submitManual()" class="px-4 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-xs font-bold text-white">Agregar</button>
          </div>
        </div>
      </div>
    }

    <!-- Modal Heredar de otro monitor (§3.3) -->
    @if (showInheritModal()) {
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div class="absolute inset-0 bg-black/70 backdrop-blur-sm" (click)="showInheritModal.set(false)"></div>
        <div class="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 max-w-md w-full relative z-10 space-y-4 shadow-2xl">
          <h4 class="text-sm font-bold text-white">Heredar inventario de otro monitor</h4>
          <p class="text-[11px] text-zinc-400">Copia los componentes confirmados o automáticos desde un monitor HTTP del mismo host.</p>
          <select [(ngModel)]="inheritFromId" class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white">
            <option value="">-- Seleccionar origen --</option>
            @for (m of monitors(); track m.id) {
              @if (m.id !== selectedMonitorId()) {
                <option [value]="m.id">{{ m.name }} ({{ m.type.toUpperCase() }})</option>
              }
            }
          </select>
          <div class="flex justify-end gap-2">
            <button type="button" (click)="showInheritModal.set(false)" class="px-3 py-1.5 rounded-lg border border-zinc-800 text-xs font-semibold text-zinc-400">Cancelar</button>
            <button type="button" (click)="submitInherit()" [disabled]="!inheritFromId" class="px-4 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 disabled:opacity-40 text-xs font-bold text-white">Copiar componentes</button>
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
  readonly changed = output<void>();

  readonly selectedMonitorId = signal<string>('');
  readonly inventory = signal<IMonitorInventory | null>(null);
  readonly isDetecting = signal(false);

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
    if (!id) {
      this.inventory.set(null);
      return;
    }
    this.loadMonitor(id);
  }

  private loadMonitor(id: string): void {
    this.vulnService.getMonitorInventory(id).subscribe({
      next: (inv) => this.inventory.set(inv),
      error: (err) => this.toast.show(extractApiErrorMessage(err, 'Error al cargar el sitio.')),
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
    if (!id || !this.manualForm.name.trim() || !this.manualForm.product.trim() || !this.manualForm.version.trim()) {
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
        error: (err) => this.toast.show(extractApiErrorMessage(err, 'Error al agregar componente.')),
      });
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
