// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  ComponentKind,
  ComponentStatus,
  CpeProduct,
  IMonitorComponentView,
  VulnerabilityService,
} from '../../core/services/vulnerability.service';
import { ToastService } from '../../core/services/toast.service';
import { ConfirmService } from '../../core/services/confirm.service';
import { extractApiErrorMessage } from '../../core/utils/api-error.util';
import { CdnVulnWarningComponent } from '../../shared/components/cdn-vuln-warning';

interface GroupedInventoryItem {
  key: string;
  label: string;
  kind: ComponentKind;
  vendor: string | null;
  product: string;
  version: string | null;
  items: IMonitorComponentView[];
}

@Component({
  selector: 'app-security-inventory-tab',
  standalone: true,
  imports: [CommonModule, FormsModule, CdnVulnWarningComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-4">
      <!-- Filtros -->
      <div class="bg-zinc-900/20 border border-zinc-800/80 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
        <div>
          <label class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1">Estado</label>
          <select
            [ngModel]="statusFilter()"
            (ngModelChange)="statusFilter.set($event); load()"
            class="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
          >
            <option value="">Todos</option>
            <option value="suggested">Sugerencias (suggested)</option>
            <option value="auto">Automáticos (auto)</option>
            <option value="confirmed">Confirmados (confirmed)</option>
            <option value="ignored">Ignorados (ignored)</option>
            <option value="gone">Ausentes (gone)</option>
          </select>
        </div>
        <div>
          <label class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1">Tipo</label>
          <select
            [ngModel]="kindFilter()"
            (ngModelChange)="kindFilter.set($event); load()"
            class="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
          >
            <option value="">Todos</option>
            <option value="application">Aplicación</option>
            <option value="library">Librería (JS/CSS)</option>
            <option value="plugin">Plugin CMS</option>
            <option value="theme">Tema CMS</option>
            <option value="runtime">Runtime</option>
            <option value="os">Sistema Operativo</option>
          </select>
        </div>
        <div>
          <label class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1">Grupo</label>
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
          <label class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1">Buscar</label>
          <input
            type="text"
            [ngModel]="searchText()"
            (ngModelChange)="searchText.set($event); load()"
            placeholder="Producto, vendor..."
            class="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-orange-500"
          />
        </div>
        <div class="flex items-center justify-end gap-2">
          <button
            type="button"
            (click)="groupByProduct.set(!groupByProduct())"
            class="px-3 py-2 rounded-lg border text-xs font-bold transition-colors"
            [class]="groupByProduct() ? 'bg-orange-600 border-orange-500 text-white' : 'bg-zinc-950 border-zinc-800 text-zinc-300'"
          >
            {{ groupByProduct() ? 'Agrupado por producto' : 'Vista por sitio' }}
          </button>
        </div>
      </div>

      <!-- Advertencia CDN / WAF / Proxy -->
      <app-cdn-vuln-warning
        [edgeSitesCount]="edgeSitesCount()"
        [edgeProviders]="edgeProviders()"
      />

      @if (isLoading()) {
        <div class="p-8 text-center text-xs text-zinc-500">Cargando inventario...</div>
      } @else if (components().length === 0) {
        <div class="bg-zinc-900/10 border border-zinc-800/80 rounded-xl p-10 text-center text-xs text-zinc-500">
          No hay componentes detectados para estos filtros.
        </div>
      } @else if (groupByProduct()) {
        <div class="space-y-3">
          @for (grp of grouped(); track grp.key) {
            <div class="bg-zinc-900/20 border border-zinc-800/80 rounded-xl overflow-hidden">
              <div class="px-4 py-3 border-b border-zinc-850 flex flex-wrap items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-2 text-xs">
                  <span class="font-bold text-white">{{ grp.label }}</span>
                  <span class="px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-[10px] font-mono text-zinc-400 uppercase">
                    {{ grp.kind }}
                  </span>
                  @if (grp.vendor) {
                    <span class="text-[11px] font-mono text-zinc-500">{{ grp.vendor }}:{{ grp.product }}</span>
                  }
                </div>
                <span class="text-xs font-bold text-orange-400">{{ grp.items.length }} sitio(s)</span>
              </div>
              <div class="divide-y divide-zinc-850">
                @for (c of grp.items; track c.id) {
                  <div class="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="font-semibold text-zinc-200">{{ c.monitorName || c.monitorId }}</span>
                      @if (c.monitorGroup) {
                        <span class="text-[10px] font-mono text-zinc-500">[{{ c.monitorGroup }}]</span>
                      }
                      <span [class]="statusClass(c.status)" class="px-2 py-0.5 rounded text-[10px] font-bold uppercase">
                        {{ c.status }}
                      </span>
                      @if (c.versionDrift; as drift) {
                        <span class="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-bold">
                          Nueva versión vista: {{ drift.detectedVersion }}
                        </span>
                      }
                      @if (c.kind === 'os' && !readOnly()) {
                        <label class="inline-flex items-center gap-1 text-[10px] text-zinc-400 cursor-pointer">
                          <input type="checkbox" [checked]="c.matchOs" (change)="toggleMatchOs(c)" class="rounded border-zinc-800 bg-zinc-950 text-orange-500" />
                          Cruzar SO con CVE
                        </label>
                      }
                    </div>
                    @if (!readOnly()) {
                      <div class="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                        @if (c.status === 'suggested' && c.version && c.cpe) {
                          <button type="button" (click)="setStatus(c, 'confirmed')" class="text-emerald-400 hover:text-emerald-300">Confirmar</button>
                        }
                        @if (c.status !== 'ignored') {
                          <button type="button" (click)="setStatus(c, 'ignored')" class="text-zinc-400 hover:text-zinc-200">Ignorar</button>
                        } @else {
                          <button type="button" (click)="setStatus(c, 'suggested')" class="text-amber-400 hover:text-amber-300">Reactivar</button>
                        }
                        <button type="button" (click)="openEdit(c)" class="text-orange-400 hover:text-orange-300">Editar / CPE</button>
                        <button type="button" (click)="deleteComp(c)" class="text-rose-400 hover:text-rose-300">Eliminar</button>
                      </div>
                    }
                  </div>
                }
              </div>
            </div>
          }
        </div>
      } @else {
        <div class="bg-zinc-900/20 border border-zinc-800/80 rounded-xl divide-y divide-zinc-850">
          @for (c of components(); track c.id) {
            <div class="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div class="space-y-0.5">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-bold text-white">{{ c.name }} {{ c.version || '(sin versión)' }}</span>
                  <span [class]="statusClass(c.status)" class="px-2 py-0.5 rounded text-[10px] font-bold uppercase">{{ c.status }}</span>
                  <span class="text-zinc-400">en <strong>{{ c.monitorName || c.monitorId }}</strong></span>
                </div>
                <p class="text-[10px] font-mono text-zinc-500">{{ c.cpe || 'Sin CPE asignado' }}</p>
              </div>
              @if (!readOnly()) {
                <div class="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                  @if (c.status === 'suggested' && c.version && c.cpe) {
                    <button type="button" (click)="setStatus(c, 'confirmed')" class="text-emerald-400 hover:text-emerald-300">Confirmar</button>
                  }
                  @if (c.status !== 'ignored') {
                    <button type="button" (click)="setStatus(c, 'ignored')" class="text-zinc-400 hover:text-zinc-200">Ignorar</button>
                  }
                  <button type="button" (click)="openEdit(c)" class="text-orange-400 hover:text-orange-300">Editar / CPE</button>
                  <button type="button" (click)="deleteComp(c)" class="text-rose-400 hover:text-rose-300">Eliminar</button>
                </div>
              }
            </div>
          }
        </div>
      }
    </div>

    <!-- Modal editar versión/vendor/product/CPE con buscador de diccionario NVD -->
    @if (editingComponent(); as comp) {
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div class="absolute inset-0 bg-black/70 backdrop-blur-sm" (click)="editingComponent.set(null)"></div>
        <div class="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 max-w-lg w-full relative z-10 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
          <h4 class="text-sm font-bold text-white">Editar componente: {{ comp.name }}</h4>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-[10px] font-bold text-zinc-400 uppercase mb-1">Vendor (NVD)</label>
              <input type="text" [(ngModel)]="editForm.vendor" class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white" />
            </div>
            <div>
              <label class="block text-[10px] font-bold text-zinc-400 uppercase mb-1">Producto</label>
              <input type="text" [(ngModel)]="editForm.product" class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white" />
            </div>
            <div>
              <label class="block text-[10px] font-bold text-zinc-400 uppercase mb-1">Versión</label>
              <input type="text" [(ngModel)]="editForm.version" class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white" />
            </div>
            <div>
              <label class="block text-[10px] font-bold text-zinc-400 uppercase mb-1">Estado</label>
              <select [(ngModel)]="editForm.status" class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white">
                <option value="confirmed">Confirmado</option>
                <option value="suggested">Sugerido</option>
                <option value="ignored">Ignorado</option>
              </select>
            </div>
          </div>
          <div>
            <label class="block text-[10px] font-bold text-zinc-400 uppercase mb-1">CPE 2.3 (opcional; vacío = se calcula con vendor/producto/versión)</label>
            <input type="text" [(ngModel)]="editForm.cpe" class="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-white" />
          </div>

          <!-- Buscador en diccionario CPE de NVD -->
          <div class="border-t border-zinc-800 pt-3 space-y-2">
            <label class="block text-[10px] font-bold text-zinc-400 uppercase">Buscar en diccionario CPE de NVD</label>
            <div class="flex gap-2">
              <input type="text" [(ngModel)]="cpeQuery" placeholder="Ej. nginx, wordpress elementor" class="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white" />
              <button type="button" (click)="searchCpeDict()" [disabled]="isSearchingCpe() || cpeQuery.trim().length < 2" class="px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 hover:border-orange-500/40 text-xs font-bold text-orange-400 disabled:opacity-40">
                {{ isSearchingCpe() ? 'Buscando...' : 'Buscar' }}
              </button>
            </div>
            @if (cpeResults().length > 0) {
              <div class="max-h-36 overflow-y-auto divide-y divide-zinc-850 border border-zinc-800 rounded-lg bg-zinc-950">
                @for (res of cpeResults(); track res.cpe) {
                  <button type="button" (click)="applyCpeResult(res)" class="w-full text-left px-3 py-2 text-[11px] hover:bg-zinc-900 transition-colors">
                    <span class="font-bold text-white block">{{ res.title || res.vendor + ':' + res.product }}</span>
                    <span class="font-mono text-[10px] text-zinc-500">{{ res.cpe }}</span>
                  </button>
                }
              </div>
            }
          </div>

          <div class="flex justify-end gap-2 pt-2">
            <button type="button" (click)="editingComponent.set(null)" class="px-3 py-1.5 rounded-lg border border-zinc-800 text-xs font-semibold text-zinc-400">Cancelar</button>
            <button type="button" (click)="saveEdit()" class="px-4 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-xs font-bold text-white">Guardar</button>
          </div>
        </div>
      </div>
    }
  `,
})
export class SecurityInventoryTabComponent {
  private readonly vulnService = inject(VulnerabilityService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);

  readonly groups = input<string[]>([]);
  readonly readOnly = input<boolean>(false);
  readonly edgeSitesCount = input<number>(0);
  readonly edgeProviders = input<string[]>([]);
  readonly changed = output<void>();

  readonly components = signal<IMonitorComponentView[]>([]);
  readonly isLoading = signal(false);

  readonly statusFilter = signal<string>('');
  readonly kindFilter = signal<string>('');
  readonly groupFilter = signal<string>('');
  readonly searchText = signal<string>('');
  readonly groupByProduct = signal<boolean>(true);

  readonly editingComponent = signal<IMonitorComponentView | null>(null);
  editForm: {
    vendor: string;
    product: string;
    version: string;
    cpe: string;
    status: 'confirmed' | 'ignored' | 'suggested';
  } = { vendor: '', product: '', version: '', cpe: '', status: 'confirmed' };

  cpeQuery = '';
  readonly cpeResults = signal<CpeProduct[]>([]);
  readonly isSearchingCpe = signal(false);

  readonly grouped = computed<GroupedInventoryItem[]>(() => {
    const map = new Map<string, GroupedInventoryItem>();
    for (const c of this.components()) {
      const key = `${c.vendor ?? ''}|${c.product}|${c.version ?? ''}`;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          key,
          label: `${c.name}${c.version ? ' ' + c.version : ''}`,
          kind: c.kind,
          vendor: c.vendor,
          product: c.product,
          version: c.version,
          items: [c],
        });
      } else {
        existing.items.push(c);
      }
    }
    return [...map.values()].sort((a, b) => b.items.length - a.items.length);
  });

  constructor() {
    this.load();
  }

  load(): void {
    this.isLoading.set(true);
    const status = this.statusFilter();
    const kind = this.kindFilter();
    this.vulnService
      .getInventory({
        status: status ? [status as ComponentStatus] : undefined,
        kind: kind ? [kind as ComponentKind] : undefined,
        group: this.groupFilter() || undefined,
        q: this.searchText() || undefined,
      })
      .subscribe({
        next: (list) => {
          this.components.set(list);
          this.isLoading.set(false);
        },
        error: (err) => {
          this.isLoading.set(false);
          this.toast.show(extractApiErrorMessage(err, 'Error al cargar inventario.'));
        },
      });
  }

  statusClass(status: ComponentStatus): string {
    switch (status) {
      case 'auto':
        return 'bg-sky-500/15 border border-sky-500/40 text-sky-300';
      case 'confirmed':
        return 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-300';
      case 'suggested':
        return 'bg-amber-500/15 border border-amber-500/40 text-amber-300';
      case 'ignored':
        return 'bg-zinc-800 border border-zinc-700 text-zinc-400';
      case 'gone':
        return 'bg-rose-500/10 border border-rose-500/30 text-rose-400';
    }
  }

  setStatus(c: IMonitorComponentView, status: 'confirmed' | 'ignored' | 'suggested'): void {
    this.vulnService.updateComponent(c.monitorId, c.id, { status }).subscribe({
      next: () => {
        this.toast.show('Componente actualizado.');
        this.load();
        this.changed.emit();
      },
      error: (err) => this.toast.show(extractApiErrorMessage(err, 'No se pudo actualizar el componente.')),
    });
  }

  toggleMatchOs(c: IMonitorComponentView): void {
    this.vulnService.updateComponent(c.monitorId, c.id, { matchOs: !c.matchOs }).subscribe({
      next: () => {
        this.toast.show('Preferencia de SO actualizada.');
        this.load();
      },
      error: (err) => this.toast.show(extractApiErrorMessage(err, 'Error al actualizar SO.')),
    });
  }

  openEdit(c: IMonitorComponentView): void {
    this.editForm = {
      vendor: c.vendor ?? '',
      product: c.product,
      version: c.version ?? '',
      cpe: c.cpe ?? '',
      status: c.status === 'auto' || c.status === 'gone' ? 'confirmed' : c.status,
    };
    this.cpeQuery = `${c.product}`;
    this.cpeResults.set([]);
    this.editingComponent.set(c);
  }

  searchCpeDict(): void {
    if (this.cpeQuery.trim().length < 2) return;
    this.isSearchingCpe.set(true);
    this.vulnService.searchCpe(this.cpeQuery).subscribe({
      next: (list) => {
        this.isSearchingCpe.set(false);
        this.cpeResults.set(list);
      },
      error: (err) => {
        this.isSearchingCpe.set(false);
        this.toast.show(extractApiErrorMessage(err, 'No se pudo consultar el diccionario CPE.'));
      },
    });
  }

  applyCpeResult(res: CpeProduct): void {
    this.editForm.vendor = res.vendor;
    this.editForm.product = res.product;
    this.editForm.cpe = '';
  }

  saveEdit(): void {
    const comp = this.editingComponent();
    if (!comp) return;
    this.vulnService
      .updateComponent(comp.monitorId, comp.id, {
        vendor: this.editForm.vendor.trim() || null,
        product: this.editForm.product.trim(),
        version: this.editForm.version.trim() || null,
        cpe: this.editForm.cpe.trim() || undefined,
        status: this.editForm.status,
      })
      .subscribe({
        next: () => {
          this.editingComponent.set(null);
          this.toast.show('Componente guardado.');
          this.load();
          this.changed.emit();
        },
        error: (err) => this.toast.show(extractApiErrorMessage(err, 'No se pudo guardar el componente.')),
      });
  }

  deleteComp(c: IMonitorComponentView): void {
    this.confirm.ask(
      '¿Eliminar componente?',
      `Se eliminará ${c.name} ${c.version ?? ''} de ${c.monitorName ?? c.monitorId} y sus hallazgos pasarán a resolved.`,
      () => {
        this.vulnService.deleteComponent(c.monitorId, c.id).subscribe({
          next: () => {
            this.toast.show('Componente eliminado.');
            this.load();
            this.changed.emit();
          },
          error: (err) => this.toast.show(extractApiErrorMessage(err, 'Error al eliminar componente.')),
        });
      },
    );
  }
}
