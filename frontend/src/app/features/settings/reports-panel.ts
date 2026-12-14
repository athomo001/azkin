// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  Component,
  ChangeDetectorRef,
  computed,
  inject,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Observable } from 'rxjs';
import {
  ReportService,
  IReportDefinition,
  ICreateReportDefinition,
  IReportScope,
  ReportFrequency,
  ReportRecipientMode,
} from '../../core/services/report.service';
import { MonitorService } from '../../core/services/monitor.service';
import { FileDownloadService } from '../../core/services/file-download.service';
import { ToastService } from '../../core/services/toast.service';
import { ConfirmService } from '../../core/services/confirm.service';
import { extractApiErrorMessage } from '../../core/utils/api-error.util';

const DAY_LABELS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const EMAIL_RE = /^\S+@\S+\.\S+$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const FREQUENCY_LABELS: Record<ReportFrequency, string> = {
  daily: 'Diario',
  weekly: 'Semanal',
  monthly: 'Mensual',
  interval: 'Cada X días',
};

function resolveBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function listTimezones(browserTz: string): string[] {
  let zones: string[];
  try {
    zones =
      (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.(
        'timeZone',
      ) ?? [];
  } catch {
    zones = [];
  }
  return [...new Set([browserTz, 'UTC', ...zones])];
}

function todayIn(timeZone: string): string {
  // en-CA formatea como YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function pad2(n: number): string {
  return n.toString().padStart(2, '0');
}

/**
 * Pestaña "Informes": crea/edita definiciones de informes periódicos de disponibilidad,
 * con alcance granular (mismo selector que Mantenimiento/permisos de Viewer), frecuencia
 * diaria/semanal/mensual/cada X días a una hora exacta en una zona horaria, y destinatarios (correo de alertas global o lista personalizada). Exclusiva de
 * Admin — sin punto de entrada fuera de `/settings`.
 */
@Component({
  selector: 'app-reports-panel',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="grid grid-cols-1 lg:grid-cols-3 gap-8">
      <!-- Formulario -->
      <div
        class="bg-zinc-900/20 border border-zinc-800/80 rounded-xl overflow-hidden shadow-lg h-fit"
      >
        <div class="p-6 space-y-4">
          <div>
            <h3 class="text-sm font-bold text-white tracking-tight">
              {{ isEditing() ? 'Editar informe' : 'Nuevo informe' }}
            </h3>
            <p class="text-[11px] text-zinc-500 mt-0.5 font-medium">
              Consolida incidentes, downtime y uptime del alcance elegido y lo envía por correo con
              un PDF adjunto.
            </p>
          </div>

          <div class="space-y-4 pt-2">
            <div>
              <label
                class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1.5"
                >Nombre</label
              >
              <input
                type="text"
                [(ngModel)]="form.name"
                placeholder="Ej. Diario — Comercial"
                class="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white placeholder-zinc-700 focus:outline-none focus:ring-1 focus:ring-orange-500/30 focus:border-orange-500 transition-all"
              />
            </div>

            <label
              class="flex items-center gap-2 bg-zinc-950/60 p-2.5 rounded-lg border border-zinc-850 cursor-pointer"
            >
              <input
                type="checkbox"
                [(ngModel)]="form.enabled"
                class="rounded border-zinc-800 bg-zinc-950 text-orange-500 focus:ring-0"
              />
              <span class="text-[11px] text-zinc-200 font-semibold">Informe habilitado</span>
            </label>

            <div class="space-y-2">
              <span class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider"
                >Frecuencia</span
              >
              <div class="grid grid-cols-2 gap-2">
                @for (f of frequencyOptions; track f.value) {
                  <label
                    class="flex items-center justify-center gap-2 bg-zinc-950/60 p-2.5 rounded-lg border cursor-pointer transition-colors"
                    [class.border-orange-500]="form.frequency === f.value"
                    [class.border-zinc-850]="form.frequency !== f.value"
                  >
                    <input
                      type="radio"
                      name="frequency"
                      [value]="f.value"
                      [(ngModel)]="form.frequency"
                      class="text-orange-500 focus:ring-0"
                    />
                    <span
                      class="text-[11px] font-semibold"
                      [class.text-orange-400]="form.frequency === f.value"
                      [class.text-zinc-300]="form.frequency !== f.value"
                      >{{ f.label }}</span
                    >
                  </label>
                }
              </div>

              <div class="grid grid-cols-2 gap-2 pt-1">
                @if (form.frequency === 'weekly') {
                  <div>
                    <label
                      class="block text-[9px] font-bold text-zinc-500 uppercase tracking-wider mb-1"
                      >Día</label
                    >
                    <select
                      [(ngModel)]="form.dayOfWeek"
                      class="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-2 py-1.5 text-[11px] text-white focus:outline-none focus:border-orange-500"
                    >
                      @for (day of dayOptions; track day.value) {
                        <option [ngValue]="day.value">{{ day.label }}</option>
                      }
                    </select>
                  </div>
                }
                @if (form.frequency === 'monthly') {
                  <div>
                    <label
                      class="block text-[9px] font-bold text-zinc-500 uppercase tracking-wider mb-1"
                      >Día del mes</label
                    >
                    <select
                      [(ngModel)]="form.dayOfMonth"
                      class="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-2 py-1.5 text-[11px] text-white focus:outline-none focus:border-orange-500"
                    >
                      @for (d of dayOfMonthOptions; track d) {
                        <option [ngValue]="d">{{ d }}</option>
                      }
                    </select>
                  </div>
                }
                @if (form.frequency === 'interval') {
                  <div>
                    <label
                      class="block text-[9px] font-bold text-zinc-500 uppercase tracking-wider mb-1"
                      >Cada (días)</label
                    >
                    <input
                      type="number"
                      min="1"
                      max="365"
                      [(ngModel)]="form.intervalDays"
                      class="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-2 py-1.5 text-[11px] text-white focus:outline-none focus:border-orange-500"
                    />
                  </div>
                }
                <div [class.col-span-2]="form.frequency === 'daily'">
                  <label
                    class="block text-[9px] font-bold text-zinc-500 uppercase tracking-wider mb-1"
                    >Hora exacta</label
                  >
                  <input
                    type="time"
                    [(ngModel)]="form.time"
                    required
                    class="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-2 py-1.5 text-[11px] text-white focus:outline-none focus:border-orange-500 [color-scheme:dark]"
                  />
                </div>
                @if (form.frequency === 'interval') {
                  <div class="col-span-2">
                    <label
                      class="block text-[9px] font-bold text-zinc-500 uppercase tracking-wider mb-1"
                      >Primer envío (fecha de inicio)</label
                    >
                    <input
                      type="date"
                      [(ngModel)]="form.startDate"
                      class="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-2 py-1.5 text-[11px] text-white focus:outline-none focus:border-orange-500 [color-scheme:dark]"
                    />
                  </div>
                }
                <div class="col-span-2">
                  <label
                    class="block text-[9px] font-bold text-zinc-500 uppercase tracking-wider mb-1"
                    >Zona horaria</label
                  >
                  <select
                    [(ngModel)]="form.timezone"
                    class="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-2 py-1.5 text-[11px] text-white focus:outline-none focus:border-orange-500"
                  >
                    @for (tz of timezoneOptions; track tz) {
                      <option [value]="tz">
                        {{ tz }}{{ tz === browserTimezone ? ' (tu navegador)' : '' }}
                      </option>
                    }
                  </select>
                </div>
              </div>
              @if (form.frequency === 'monthly' && form.dayOfMonth > 28) {
                <p class="text-[10px] text-zinc-500">
                  En los meses que no tienen el día {{ form.dayOfMonth }}, se envía el último día
                  del mes.
                </p>
              }
              @if (form.timezone !== browserTimezone) {
                <p class="text-[10px] text-amber-400">
                  La zona elegida ({{ form.timezone }}) no es la de tu navegador ({{
                    browserTimezone
                  }}): el correo llegará a esa hora en {{ form.timezone }}.
                </p>
              }
              <p class="text-[10px] text-zinc-500">{{ schedulePreview() }}</p>
            </div>

            <!-- Alcance granular (mismo patrón que Mantenimiento/permisos de Viewer) -->
            <div class="space-y-3 border-t border-zinc-850 pt-4">
              <span class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider"
                >Alcance</span
              >

              <label
                class="flex items-center gap-2 bg-zinc-950/60 p-2.5 rounded-lg border border-zinc-850 cursor-pointer"
              >
                <input
                  type="checkbox"
                  [checked]="isAllSelected()"
                  (change)="setAllSelected($any($event.target).checked)"
                  class="rounded border-zinc-800 bg-zinc-950 text-orange-500 focus:ring-0"
                />
                <span class="text-[11px] text-zinc-200 font-semibold"
                  >Todo el pool de monitores</span
                >
              </label>

              @if (!isAllSelected()) {
                <div class="space-y-2 animate-fade-in">
                  <div>
                    <span
                      class="block text-[9px] font-bold text-zinc-500 uppercase tracking-wider mb-1"
                      >Por grupo</span
                    >
                    @if (uniqueGroups().length === 0) {
                      <p class="text-[10px] text-zinc-600">No hay grupos de monitores definidos.</p>
                    }
                    <div class="space-y-1 max-h-28 overflow-y-auto pr-1">
                      @for (g of uniqueGroups(); track g) {
                        <label class="flex items-center gap-2 px-1 py-0.5 cursor-pointer">
                          <input
                            type="checkbox"
                            [checked]="isGroupChecked(g)"
                            (change)="toggleGroup(g)"
                            class="rounded border-zinc-800 bg-zinc-950 text-orange-500 focus:ring-0"
                          />
                          <span class="text-[11px] text-zinc-300 font-mono">{{ g }}</span>
                        </label>
                      }
                    </div>
                  </div>
                  <div>
                    <span
                      class="block text-[9px] font-bold text-zinc-500 uppercase tracking-wider mb-1"
                      >Por monitor</span
                    >
                    @if (monitorService.monitors().length === 0) {
                      <p class="text-[10px] text-zinc-600">No hay monitores creados todavía.</p>
                    }
                    <div class="space-y-1 max-h-28 overflow-y-auto pr-1">
                      @for (m of monitorService.monitors(); track m.id) {
                        <label class="flex items-center gap-2 px-1 py-0.5 cursor-pointer">
                          <input
                            type="checkbox"
                            [checked]="isMonitorChecked(m.id)"
                            (change)="toggleMonitor(m.id)"
                            class="rounded border-zinc-800 bg-zinc-950 text-orange-500 focus:ring-0"
                          />
                          <span class="text-[11px] text-zinc-300">{{ m.name }}</span>
                        </label>
                      }
                    </div>
                  </div>
                </div>
              }

              @if (form.scope.length === 0) {
                <p class="text-[10px] text-rose-400">
                  Sin alcance seleccionado — el informe no incluirá ningún monitor.
                </p>
              }
            </div>

            <!-- Destinatarios -->
            <div class="space-y-2 border-t border-zinc-850 pt-4">
              <span class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider"
                >Destinatarios</span
              >
              <div class="flex gap-2">
                <label
                  class="flex-1 flex items-center justify-center gap-2 bg-zinc-950/60 p-2.5 rounded-lg border cursor-pointer transition-colors text-center"
                  [class.border-orange-500]="form.recipientMode === 'default_alert_email'"
                  [class.border-zinc-850]="form.recipientMode !== 'default_alert_email'"
                >
                  <input
                    type="radio"
                    name="recipientMode"
                    value="default_alert_email"
                    [(ngModel)]="form.recipientMode"
                    class="text-orange-500 focus:ring-0"
                  />
                  <span
                    class="text-[11px] font-semibold"
                    [class.text-orange-400]="form.recipientMode === 'default_alert_email'"
                    [class.text-zinc-300]="form.recipientMode !== 'default_alert_email'"
                    >Correo de alertas global</span
                  >
                </label>
                <label
                  class="flex-1 flex items-center justify-center gap-2 bg-zinc-950/60 p-2.5 rounded-lg border cursor-pointer transition-colors text-center"
                  [class.border-orange-500]="form.recipientMode === 'custom_list'"
                  [class.border-zinc-850]="form.recipientMode !== 'custom_list'"
                >
                  <input
                    type="radio"
                    name="recipientMode"
                    value="custom_list"
                    [(ngModel)]="form.recipientMode"
                    class="text-orange-500 focus:ring-0"
                  />
                  <span
                    class="text-[11px] font-semibold"
                    [class.text-orange-400]="form.recipientMode === 'custom_list'"
                    [class.text-zinc-300]="form.recipientMode !== 'custom_list'"
                    >Lista personalizada</span
                  >
                </label>
              </div>
              @if (form.recipientMode === 'default_alert_email') {
                <p class="text-[10px] text-zinc-500">
                  Usa el destinatario configurado en "SMTP de Aplicación" (pestaña Sistema).
                </p>
              } @else {
                <input
                  type="text"
                  [(ngModel)]="form.recipientEmailsText"
                  placeholder="correo1@empresa.com, correo2@empresa.com"
                  class="w-full bg-zinc-950/60 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white placeholder-zinc-700 focus:outline-none focus:ring-1 focus:ring-orange-500/30 focus:border-orange-500 transition-all"
                />
                <p class="text-[10px] text-zinc-500">Separa varios correos con comas.</p>
              }
            </div>

            <div class="pt-3 border-t border-zinc-900 space-y-2.5">
              <label class="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  [(ngModel)]="form.includeVulnerabilities"
                  class="rounded border-zinc-700 bg-zinc-950 text-orange-500 focus:ring-0"
                />
                <span class="text-xs font-bold text-zinc-200">
                  Incluir resumen de vulnerabilidades activas (CVE)
                </span>
              </label>
              @if (form.includeVulnerabilities) {
                <div class="pl-6 space-y-2">
                  <div class="flex flex-wrap items-center gap-2">
                    <label class="text-[10px] font-bold text-zinc-400 uppercase tracking-wider">
                      Severidad mínima (CVSS):
                    </label>
                    <input
                      type="number"
                      min="0.1"
                      max="10"
                      step="0.1"
                      [(ngModel)]="form.vulnerabilityMinScore"
                      class="w-24 bg-zinc-950/60 border border-zinc-800 rounded-lg px-2.5 py-1 text-xs font-mono text-white focus:outline-none focus:ring-1 focus:ring-orange-500/30 focus:border-orange-500"
                    />
                    <div class="flex items-center gap-1">
                      @for (preset of [4, 6, 7, 9]; track preset) {
                        <button
                          type="button"
                          (click)="form.vulnerabilityMinScore = preset"
                          class="px-2 py-0.5 rounded border text-[10px] font-mono transition-colors"
                          [class.bg-orange-500/15]="form.vulnerabilityMinScore === preset"
                          [class.border-orange-500]="form.vulnerabilityMinScore === preset"
                          [class.text-orange-400]="form.vulnerabilityMinScore === preset"
                          [class.bg-zinc-950]="form.vulnerabilityMinScore !== preset"
                          [class.border-zinc-800]="form.vulnerabilityMinScore !== preset"
                          [class.text-zinc-400]="form.vulnerabilityMinScore !== preset"
                        >
                          ≥ {{ preset }}
                        </button>
                      }
                    </div>
                  </div>
                  <p class="text-[10px] text-zinc-500">
                    Solo incluye hallazgos abiertos cuya puntuación CVSS sea igual o superior al umbral (excluye sitios marcados para omitir análisis CVE).
                  </p>
                </div>
              }
            </div>
          </div>
        </div>

        <div
          class="bg-zinc-950/60 px-6 py-4 border-t border-zinc-850 flex items-center justify-end gap-3"
        >
          @if (isEditing()) {
            <button
              (click)="resetForm()"
              [disabled]="formBusy()"
              class="px-3 py-1.5 rounded-lg border border-zinc-800 text-xs font-semibold text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Cancelar
            </button>
          }
          <button
            (click)="onSaveAndSendNow()"
            [disabled]="formBusy()"
            class="px-3 py-1.5 rounded-lg border border-sky-800/60 text-sky-400 hover:bg-sky-950/40 text-xs font-bold transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {{ sendingNow() ? 'Enviando…' : 'Enviar ahora' }}
          </button>
          <button
            (click)="onSave()"
            [disabled]="formBusy()"
            class="px-4 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-xs font-bold transition-all shadow-md disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {{ saving() ? 'Guardando…' : isEditing() ? 'Guardar cambios' : 'Crear informe' }}
          </button>
        </div>
      </div>

      <!-- Listado -->
      <div class="col-span-2 space-y-4">
        <div class="flex items-center justify-between">
          <h3 class="text-xs font-bold text-zinc-400 uppercase tracking-widest">
            Informes configurados
          </h3>
          <span class="text-[10px] text-zinc-500 font-mono font-bold">{{
            reportService.definitions().length
          }}</span>
        </div>

        @if (reportService.definitions().length === 0) {
          <div class="text-center py-10 bg-zinc-900/10 border border-zinc-800/80 rounded-xl">
            <p class="text-zinc-500 text-xs font-medium">No hay informes configurados todavía.</p>
          </div>
        } @else {
          <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
            @for (d of reportService.definitions(); track d.id) {
              <div
                class="bg-zinc-900/20 border rounded-xl p-4 flex flex-col gap-3"
                [class.border-sky-900/50]="d.enabled"
                [class.border-zinc-850]="!d.enabled"
              >
                <div class="flex justify-between items-start gap-2">
                  <span class="text-xs font-black text-zinc-200">{{ d.name }}</span>
                  <span
                    class="text-[9px] px-2 py-0.5 rounded font-mono uppercase font-bold shrink-0"
                    [class.bg-sky-500/10]="d.enabled"
                    [class.border-sky-500/20]="d.enabled"
                    [class.text-sky-400]="d.enabled"
                    [class.border]="true"
                    [class.bg-zinc-900]="!d.enabled"
                    [class.border-zinc-800]="!d.enabled"
                    [class.text-zinc-500]="!d.enabled"
                  >
                    {{ d.enabled ? 'Activo' : 'Deshabilitado' }}
                  </span>
                </div>
                <p class="text-[10px] text-zinc-500">{{ formatSchedule(d) }}</p>
                @if (d.enabled && d.nextRunAt) {
                  <p class="text-[10px] text-sky-400">
                    Próximo envío: {{ formatInZone(d.nextRunAt, d.timezone) }}
                  </p>
                }
                @if (d.lastError) {
                  <p
                    class="text-[10px] text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded px-2 py-1"
                    [title]="d.lastError"
                  >
                    Último envío falló: {{ d.lastError }}
                  </p>
                }
                <div class="flex flex-wrap gap-1">
                  @for (s of d.scope; track $index) {
                    <span
                      class="text-[9px] bg-zinc-950 border border-zinc-900 text-zinc-400 px-1.5 py-0.5 rounded font-mono font-medium"
                    >
                      {{
                        s.type === 'all'
                          ? 'Todo'
                          : s.type === 'monitor'
                            ? monitorNameById(s.value)
                            : s.value
                      }}
                    </span>
                  }
                  @if (d.includeVulnerabilities) {
                    <span
                      class="text-[9px] bg-amber-500/10 border border-amber-500/30 text-amber-400 px-1.5 py-0.5 rounded font-mono font-bold"
                    >
                      CVE ≥ {{ d.vulnerabilityMinScore ?? 6 }}
                    </span>
                  }
                </div>
                <p class="text-[10px] text-zinc-500 truncate" [title]="recipientSummary(d)">
                  {{ recipientSummary(d) }}
                </p>
                @if (d.lastSentAt) {
                  <p class="text-[9px] text-zinc-600">
                    Último envío: {{ formatInZone(d.lastSentAt, d.timezone) }}
                  </p>
                }
                <div
                  class="flex items-center justify-end gap-3 border-t border-zinc-900 pt-3 text-[10px] font-bold flex-wrap"
                >
                  <button
                    (click)="onEdit(d)"
                    class="text-zinc-400 hover:text-zinc-200 transition-colors"
                  >
                    Editar
                  </button>
                  <button
                    (click)="onSendTest(d)"
                    class="text-sky-500 hover:text-sky-400 transition-colors"
                  >
                    Enviar prueba
                  </button>
                  <button
                    (click)="onDownload(d)"
                    class="text-amber-500 hover:text-amber-400 transition-colors"
                  >
                    Descargar PDF
                  </button>
                  <button
                    (click)="onDelete(d)"
                    class="text-rose-500 hover:text-rose-400 transition-colors"
                  >
                    Eliminar
                  </button>
                </div>
              </div>
            }
          </div>
        }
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
export class ReportsPanelComponent {
  readonly reportService = inject(ReportService);
  readonly monitorService = inject(MonitorService);
  private readonly fileDownload = inject(FileDownloadService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly dayOptions = DAY_LABELS.map((label, value) => ({ value, label }));
  readonly dayOfMonthOptions = Array.from({ length: 31 }, (_, i) => i + 1);
  readonly frequencyOptions = (Object.keys(FREQUENCY_LABELS) as ReportFrequency[]).map((value) => ({
    value,
    label: FREQUENCY_LABELS[value],
  }));
  readonly browserTimezone = resolveBrowserTimezone();
  readonly timezoneOptions = listTimezones(this.browserTimezone);

  readonly isEditing = signal(false);
  readonly saving = signal(false);
  readonly sendingNow = signal(false);
  readonly formBusy = computed(() => this.saving() || this.sendingNow());
  editingId: string | null = null;
  form = this.getEmptyForm();

  readonly uniqueGroups = computed(() => {
    const groups = this.monitorService
      .monitors()
      .map((m) => m.group)
      .filter((g): g is string => !!g && g.trim().length > 0);
    return [...new Set(groups)];
  });

  constructor() {
    this.reportService.loadDefinitions().subscribe();
  }

  private getEmptyForm() {
    return {
      name: '',
      enabled: true,
      frequency: 'daily' as ReportFrequency,
      time: '08:00',
      dayOfWeek: 1,
      dayOfMonth: 1,
      intervalDays: 3,
      startDate: todayIn(this.browserTimezone),
      timezone: this.browserTimezone,
      scope: [] as IReportScope[],
      recipientMode: 'default_alert_email' as ReportRecipientMode,
      recipientEmailsText: '',
      includeVulnerabilities: false,
      vulnerabilityMinScore: 6,
    };
  }

  isAllSelected(): boolean {
    return this.form.scope.some((s) => s.type === 'all');
  }

  setAllSelected(checked: boolean): void {
    this.form.scope = checked ? [{ type: 'all' }] : [];
  }

  isGroupChecked(group: string): boolean {
    return this.form.scope.some((s) => s.type === 'group' && s.value === group);
  }

  toggleGroup(group: string): void {
    this.form.scope = this.isGroupChecked(group)
      ? this.form.scope.filter((s) => !(s.type === 'group' && s.value === group))
      : [...this.form.scope, { type: 'group', value: group }];
  }

  isMonitorChecked(monitorId: string): boolean {
    return this.form.scope.some((s) => s.type === 'monitor' && s.value === monitorId);
  }

  toggleMonitor(monitorId: string): void {
    this.form.scope = this.isMonitorChecked(monitorId)
      ? this.form.scope.filter((s) => !(s.type === 'monitor' && s.value === monitorId))
      : [...this.form.scope, { type: 'monitor', value: monitorId }];
  }

  monitorNameById(id?: string): string {
    if (!id) return 'Todo';
    return this.monitorService.monitors().find((m) => m.id === id)?.name ?? id;
  }

  formatSchedule(
    d: Pick<
      IReportDefinition,
      | 'frequency'
      | 'hour'
      | 'minute'
      | 'dayOfWeek'
      | 'dayOfMonth'
      | 'intervalDays'
      | 'startDate'
      | 'timezone'
    >,
  ): string {
    const time = `${pad2(d.hour)}:${pad2(d.minute ?? 0)}`;
    const zone = ` (${d.timezone})`;
    switch (d.frequency) {
      case 'daily':
        return `Diario a las ${time}${zone}`;
      case 'weekly':
        return `Semanal, ${DAY_LABELS[d.dayOfWeek ?? 0]} a las ${time}${zone}`;
      case 'monthly':
        return `Mensual, día ${d.dayOfMonth ?? 1} a las ${time}${zone}`;
      case 'interval':
        return `Cada ${d.intervalDays ?? 1} día(s) a las ${time}, desde ${d.startDate ?? 'hoy'}${zone}`;
    }
  }

  /** Vista previa en lenguaje natural de la programación del formulario. */
  schedulePreview(): string {
    const match = TIME_RE.exec(this.form.time);
    if (!match) return 'Indica una hora válida (HH:MM).';
    return this.formatSchedule({
      frequency: this.form.frequency,
      hour: Number(match[1]),
      minute: Number(match[2]),
      dayOfWeek: this.form.dayOfWeek,
      dayOfMonth: this.form.dayOfMonth,
      intervalDays: this.form.intervalDays,
      startDate: this.form.startDate,
      timezone: this.form.timezone,
    });
  }

  /** Fecha/hora en la zona del informe (no en la del navegador), para que coincida con lo configurado. */
  formatInZone(iso: string, timeZone: string): string {
    try {
      return (
        new Intl.DateTimeFormat('es', {
          timeZone,
          dateStyle: 'medium',
          timeStyle: 'short',
        }).format(new Date(iso)) + ` (${timeZone})`
      );
    } catch {
      return new Date(iso).toLocaleString();
    }
  }

  recipientSummary(d: IReportDefinition): string {
    if (d.recipientMode === 'default_alert_email') return 'Correo de alertas global';
    return d.recipientEmails.length > 0
      ? d.recipientEmails.join(', ')
      : 'Sin destinatarios configurados';
  }

  private parseEmails(text: string): string[] {
    return text
      .split(',')
      .map((e) => e.trim())
      .filter((e) => e.length > 0);
  }

  resetForm(): void {
    this.isEditing.set(false);
    this.editingId = null;
    this.form = this.getEmptyForm();
    this.cdr.markForCheck();
  }

  onEdit(definition: IReportDefinition): void {
    this.isEditing.set(true);
    this.editingId = definition.id;
    this.form = {
      name: definition.name,
      enabled: definition.enabled,
      frequency: definition.frequency,
      time: `${pad2(definition.hour)}:${pad2(definition.minute ?? 0)}`,
      dayOfWeek: definition.dayOfWeek ?? 1,
      dayOfMonth: definition.dayOfMonth ?? 1,
      intervalDays: definition.intervalDays ?? 3,
      startDate: definition.startDate ?? todayIn(definition.timezone || this.browserTimezone),
      timezone: definition.timezone || this.browserTimezone,
      scope: [...definition.scope],
      recipientMode: definition.recipientMode,
      recipientEmailsText: definition.recipientEmails.join(', '),
      includeVulnerabilities: definition.includeVulnerabilities ?? false,
      vulnerabilityMinScore: definition.vulnerabilityMinScore ?? 6,
    };
  }

  /** Valida el formulario y arma el payload, o muestra el toast de error y devuelve null. */
  private buildPayloadOrNull(): ICreateReportDefinition | null {
    if (!this.form.name.trim()) {
      this.toast.show('El nombre es obligatorio.');
      return null;
    }
    if (this.form.scope.length === 0) {
      this.toast.show('Debes seleccionar al menos un alcance (todo, grupo o monitor).');
      return null;
    }

    const timeMatch = TIME_RE.exec(this.form.time);
    if (!timeMatch) {
      this.toast.show('Indica una hora válida (HH:MM).');
      return null;
    }
    const intervalDays = Number(this.form.intervalDays);
    if (
      this.form.frequency === 'interval' &&
      (!Number.isInteger(intervalDays) || intervalDays < 1 || intervalDays > 365)
    ) {
      this.toast.show('"Cada X días" debe ser un número entero entre 1 y 365.');
      return null;
    }
    if (this.form.frequency === 'interval' && !/^\d{4}-\d{2}-\d{2}$/.test(this.form.startDate)) {
      this.toast.show('Indica la fecha del primer envío.');
      return null;
    }

    const recipientEmails = this.parseEmails(this.form.recipientEmailsText);
    if (this.form.recipientMode === 'custom_list') {
      if (recipientEmails.length === 0) {
        this.toast.show('Indica al menos un correo en la lista personalizada.');
        return null;
      }
      const invalid = recipientEmails.find((e) => !EMAIL_RE.test(e));
      if (invalid) {
        this.toast.show(`Correo inválido: ${invalid}`);
        return null;
      }
    }

    const vulnerabilityMinScore = Number(this.form.vulnerabilityMinScore);
    if (
      this.form.includeVulnerabilities &&
      (Number.isNaN(vulnerabilityMinScore) || vulnerabilityMinScore < 0.1 || vulnerabilityMinScore > 10)
    ) {
      this.toast.show('La severidad mínima (CVSS) debe estar entre 0.1 y 10.');
      return null;
    }

    return {
      name: this.form.name,
      enabled: this.form.enabled,
      frequency: this.form.frequency,
      scope: this.form.scope,
      hour: Number(timeMatch[1]),
      minute: Number(timeMatch[2]),
      timezone: this.form.timezone,
      dayOfWeek: this.form.frequency === 'weekly' ? Number(this.form.dayOfWeek) : undefined,
      dayOfMonth: this.form.frequency === 'monthly' ? Number(this.form.dayOfMonth) : undefined,
      intervalDays: this.form.frequency === 'interval' ? intervalDays : undefined,
      startDate: this.form.frequency === 'interval' ? this.form.startDate : undefined,
      recipientMode: this.form.recipientMode,
      recipientEmails,
      includeVulnerabilities: this.form.includeVulnerabilities,
      vulnerabilityMinScore: this.form.includeVulnerabilities ? vulnerabilityMinScore : undefined,
    };
  }

  private persist(payload: ICreateReportDefinition): Observable<IReportDefinition> {
    return this.isEditing() && this.editingId
      ? this.reportService.update(this.editingId, payload)
      : this.reportService.create(payload);
  }

  onSave(): void {
    if (this.formBusy()) return;
    const payload = this.buildPayloadOrNull();
    if (!payload) return;
    const wasEditing = this.isEditing();

    this.saving.set(true);
    this.persist(payload).subscribe({
      next: () => {
        this.saving.set(false);
        this.resetForm();
        this.toast.show(wasEditing ? 'Informe actualizado.' : 'Informe creado.');
      },
      error: (err) => {
        this.saving.set(false);
        this.toast.show(extractApiErrorMessage(err, 'Error al guardar el informe.'));
      },
    });
  }

  /** "Enviar ahora": guarda la definición y de inmediato dispara un envío de prueba del periodo
   * vigente (24 h si es diario, 7 días si es semanal, el mes anterior si es mensual, o los últimos X días) — sin esperar a la hora
   * programada. A diferencia de `onSave()`, deja el formulario en modo edición sobre el informe
   * recién guardado en vez de resetearlo a uno nuevo: si el usuario repite la acción mientras el
   * envío todavía está en curso, actualiza el mismo informe en vez de crear uno duplicado. */
  onSaveAndSendNow(): void {
    if (this.formBusy()) return;
    const payload = this.buildPayloadOrNull();
    if (!payload) return;

    this.sendingNow.set(true);
    this.persist(payload).subscribe({
      next: (definition) => {
        this.onEdit(definition);
        this.reportService.sendTest(definition.id).subscribe({
          next: () => {
            this.sendingNow.set(false);
            this.toast.show(`Informe guardado y enviado: "${definition.name}".`);
          },
          error: (err) => {
            this.sendingNow.set(false);
            this.toast.show(
              extractApiErrorMessage(err, 'El informe se guardó, pero falló el envío.'),
            );
          },
        });
      },
      error: (err) => {
        this.sendingNow.set(false);
        this.toast.show(extractApiErrorMessage(err, 'Error al guardar el informe.'));
      },
    });
  }

  onSendTest(definition: IReportDefinition): void {
    this.reportService.sendTest(definition.id).subscribe({
      next: () => this.toast.show(`Correo de prueba enviado para "${definition.name}".`),
      error: (err) =>
        this.toast.show(extractApiErrorMessage(err, 'Error al enviar el correo de prueba.')),
    });
  }

  onDownload(definition: IReportDefinition): void {
    this.reportService.downloadPdf(definition.id).subscribe({
      next: (blob) => this.fileDownload.downloadFileBlob(blob, `informe-${definition.id}.pdf`),
      error: (err) => this.toast.show(extractApiErrorMessage(err, 'Error al descargar el PDF.')),
    });
  }

  onDelete(definition: IReportDefinition): void {
    this.confirm.ask(
      '¿Eliminar informe?',
      `Se eliminará "${definition.name}" y dejará de enviarse. Esta acción no se puede deshacer.`,
      () => {
        this.reportService.delete(definition.id).subscribe({
          next: () => this.toast.show('Informe eliminado.'),
          error: (err) =>
            this.toast.show(extractApiErrorMessage(err, 'Error al eliminar el informe.')),
        });
      },
    );
  }
}
