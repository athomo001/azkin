// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  computed,
  inject,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import * as echarts from 'echarts';
import {
  DebugService,
  DebugMonitorOverview,
  DebugSummary,
  DebugTrace,
  DebugDuration,
  DebugExportFormat,
  DebugRange,
  DEBUG_DURATION_OPTIONS,
} from '../../core/services/debug.service';
import { MonitorService } from '../../core/services/monitor.service';
import { ToastService } from '../../core/services/toast.service';
import { ConfirmService } from '../../core/services/confirm.service';
import { FileDownloadService } from '../../core/services/file-download.service';
import { extractApiErrorMessage } from '../../core/utils/api-error.util';
import {
  describeTraceStages,
  extractRawDebugLog,
  TRACE_STATUS_COLORS,
} from '../../core/utils/debug-trace.util';
import { TooltipParam } from '../../shared/charts/tooltip-params';

/**
 * Ajustes → Debug. Lista los monitores en modo debug (y los que conservan trazas) con sus
 * estadísticas, y abre la vista de análisis de cada uno: línea de tiempo, tiempos por etapa,
 * errores agrupados, resumen automático, recomendaciones, trazas con su detalle, exportación y
 * borrado. Solo Admin (la pestaña vive dentro de /settings, que ya es exclusiva de Admin).
 */
@Component({
  selector: 'app-debug-panel',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-6">
      <!-- ======================= LISTA ======================= -->
      @if (!selected()) {
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h3 class="text-lg font-bold text-white">Monitores en modo debug</h3>
            <p class="text-xs text-zinc-500 mt-1 max-w-2xl">
              Un monitor en debug se sigue chequeando igual, pero no envía alertas, no cuenta en el
              uptime ni en los informes, y guarda una traza detallada de cada chequeo (15 días). Se
              activa desde el formulario del monitor («Modo debug») o aquí abajo por grupo.
            </p>
          </div>
          <div class="text-right text-xs text-zinc-400">
            <p>
              <span class="font-bold text-fuchsia-300">{{ withoutAlerts() }}</span> sin alertas
              ahora
            </p>
            <p>{{ totalTraces() | number }} trazas guardadas</p>
          </div>
        </div>

        <!-- Activación masiva por grupo -->
        <div
          class="flex flex-wrap items-end gap-2 bg-zinc-950/60 border border-zinc-800 rounded-xl p-3"
        >
          <div>
            <label class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
              >Grupo</label
            >
            <select
              [(ngModel)]="bulkGroup"
              class="bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-white"
            >
              <option value="">— elegir —</option>
              @for (g of groups(); track g) {
                <option [value]="g">{{ g }}</option>
              }
            </select>
          </div>
          <div>
            <label class="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1"
              >Duración</label
            >
            <select
              [(ngModel)]="bulkDuration"
              class="bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-white"
            >
              @for (d of durations; track d.value) {
                <option [value]="d.value">{{ d.label }}</option>
              }
            </select>
          </div>
          <button
            (click)="bulk(true)"
            [disabled]="!bulkGroup"
            class="px-3 py-1.5 rounded-lg bg-fuchsia-600 hover:bg-fuchsia-500 disabled:bg-zinc-800 disabled:text-zinc-600 text-xs font-bold"
          >
            Activar debug en el grupo
          </button>
          <button
            (click)="bulk(false)"
            [disabled]="!bulkGroup"
            class="px-3 py-1.5 rounded-lg border border-zinc-700 hover:bg-zinc-800 disabled:text-zinc-600 text-xs font-bold"
          >
            Desactivar en el grupo
          </button>
          <div class="ml-auto flex flex-wrap items-end gap-2">
            <select
              [(ngModel)]="exportFormat"
              class="bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-white"
            >
              <option value="json">JSON</option>
              <option value="ndjson">NDJSON</option>
              <option value="csv">CSV</option>
            </select>
            <label class="flex items-center gap-1 text-[11px] text-zinc-400"
              ><input type="checkbox" [(ngModel)]="exportBody" class="rounded border-zinc-800" />
              incluir body</label
            >
            <button
              (click)="exportSelected()"
              [disabled]="busy()"
              class="px-3 py-1.5 rounded-lg border border-zinc-700 hover:bg-zinc-800 text-xs font-bold"
            >
              Exportar {{ checked().size ? checked().size + ' seleccionados' : 'todos' }} (ZIP)
            </button>
            <button
              (click)="deleteAll()"
              class="px-3 py-1.5 rounded-lg border border-rose-800 text-rose-300 hover:bg-rose-950 text-xs font-bold"
            >
              Borrar todas las trazas
            </button>
          </div>
        </div>

        @if (loading()) {
          <p class="text-xs text-zinc-500">Cargando…</p>
        } @else if (rows().length === 0) {
          <div class="text-center py-10 border border-dashed border-zinc-800 rounded-xl">
            <p class="text-sm text-zinc-400">Ningún monitor está en modo debug.</p>
            <p class="text-xs text-zinc-600 mt-1">
              Edita un monitor y marca «Modo debug (diagnóstico)», o actívalo por grupo arriba.
            </p>
          </div>
        } @else {
          <div class="overflow-x-auto border border-zinc-800 rounded-xl">
            <table class="w-full text-xs">
              <thead class="bg-zinc-950 text-zinc-500 uppercase tracking-wider text-[10px]">
                <tr>
                  <th class="p-2 w-6"></th>
                  <th class="p-2 text-left">Monitor</th>
                  <th class="p-2 text-left">Estado debug</th>
                  <th class="p-2 text-right">Chequeos 24 h</th>
                  <th class="p-2 text-right">% fallos</th>
                  <th class="p-2 text-right">Cambios</th>
                  <th class="p-2 text-left">Error más frecuente</th>
                  <th class="p-2 text-right">p50 / p95</th>
                  <th class="p-2 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody>
                @for (r of rows(); track r.id) {
                  <tr class="border-t border-zinc-900 hover:bg-zinc-900/40">
                    <td class="p-2">
                      <input
                        type="checkbox"
                        [checked]="checked().has(r.id)"
                        (change)="toggleCheck(r.id)"
                        class="rounded border-zinc-800"
                      />
                    </td>
                    <td class="p-2">
                      <p class="font-bold text-white">{{ r.name }}</p>
                      <p class="text-[10px] text-zinc-500">
                        {{ r.type.toUpperCase() }}{{ r.group ? ' · ' + r.group : '' }} ·
                        {{ r.traceCount | number }} trazas
                      </p>
                    </td>
                    <td class="p-2">
                      @if (r.debugActive) {
                        <span
                          class="px-2 py-0.5 rounded-full bg-fuchsia-500/15 border border-fuchsia-500/40 text-fuchsia-300 font-bold text-[10px]"
                          >DEBUG</span
                        >
                        <p class="text-[10px] text-zinc-500 mt-1">
                          {{
                            r.debugUntil
                              ? 'vence ' + (r.debugUntil | date: 'dd/MM HH:mm')
                              : 'sin vencimiento'
                          }}
                        </p>
                      } @else {
                        <span class="text-zinc-500">Inactivo (conserva trazas)</span>
                      }
                    </td>
                    <td class="p-2 text-right text-zinc-300">{{ r.checks }}</td>
                    <td class="p-2 text-right" [class.text-rose-400]="r.failureRate > 0.05">
                      {{ r.failureRate * 100 | number: '1.0-1' }} %
                    </td>
                    <td class="p-2 text-right text-zinc-300">{{ r.transitions }}</td>
                    <td class="p-2 font-mono text-[10px] text-amber-300">
                      {{ r.topError ?? '—' }}
                    </td>
                    <td class="p-2 text-right text-zinc-300">
                      {{ r.latency.p50 ?? '—' }} / {{ r.latency.p95 ?? '—' }} ms
                    </td>
                    <td class="p-2 text-right whitespace-nowrap space-x-1">
                      <button
                        (click)="open(r)"
                        class="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 font-bold"
                      >
                        Ver análisis
                      </button>
                      @if (r.debugActive) {
                        <select
                          #ext
                          (change)="extend(r, $any(ext.value)); ext.value = ''"
                          class="bg-zinc-950 border border-zinc-800 rounded px-1 py-1 text-[11px]"
                        >
                          <option value="">Extender…</option>
                          @for (d of durations; track d.value) {
                            <option [value]="d.value">{{ d.label }}</option>
                          }
                        </select>
                        <button
                          (click)="disable(r)"
                          class="px-2 py-1 rounded border border-zinc-700 hover:bg-zinc-800"
                        >
                          Desactivar
                        </button>
                      } @else {
                        <button
                          (click)="extend(r, '36h')"
                          class="px-2 py-1 rounded border border-fuchsia-700 text-fuchsia-300 hover:bg-fuchsia-950"
                        >
                          Reactivar 36 h
                        </button>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      }

      <!-- ======================= ANÁLISIS DE UN MONITOR ======================= -->
      @if (selected(); as sel) {
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-3">
            <button
              (click)="close()"
              class="px-2 py-1 rounded border border-zinc-700 hover:bg-zinc-800 text-xs"
            >
              ← Volver
            </button>
            <div>
              <h3 class="text-lg font-bold text-white">{{ sel.name }}</h3>
              <p class="text-[11px] text-zinc-500">
                {{
                  sel.debugActive
                    ? sel.debugUntil
                      ? 'En debug hasta ' + (sel.debugUntil | date: 'dd/MM/yyyy HH:mm')
                      : 'En debug sin vencimiento'
                    : 'Debug inactivo'
                }}
              </p>
            </div>
          </div>
          <div class="flex flex-wrap items-end gap-2">
            <div>
              <label class="block text-[10px] text-zinc-500 uppercase">Desde</label>
              <input
                type="datetime-local"
                [(ngModel)]="rangeFrom"
                class="bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-xs text-white"
              />
            </div>
            <div>
              <label class="block text-[10px] text-zinc-500 uppercase">Hasta</label>
              <input
                type="datetime-local"
                [(ngModel)]="rangeTo"
                class="bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-xs text-white"
              />
            </div>
            <button
              (click)="loadAnalysis()"
              class="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-xs font-bold"
            >
              Aplicar rango
            </button>
            <button
              (click)="checkNow(sel)"
              [disabled]="busy()"
              class="px-3 py-1.5 rounded bg-orange-600 hover:bg-orange-500 disabled:bg-zinc-800 text-xs font-bold"
            >
              Probar ahora
            </button>
            <select
              [(ngModel)]="exportFormat"
              class="bg-zinc-950 border border-zinc-800 rounded px-2 py-1.5 text-xs text-white"
            >
              <option value="json">JSON</option>
              <option value="ndjson">NDJSON</option>
              <option value="csv">CSV</option>
            </select>
            <label class="flex items-center gap-1 text-[11px] text-zinc-400"
              ><input type="checkbox" [(ngModel)]="exportBody" class="rounded border-zinc-800" />
              body</label
            >
            <button
              (click)="exportOne(sel)"
              [disabled]="busy()"
              class="px-3 py-1.5 rounded border border-zinc-700 hover:bg-zinc-800 text-xs font-bold"
            >
              Exportar
            </button>
            <button
              (click)="deleteRange(sel)"
              class="px-3 py-1.5 rounded border border-rose-800 text-rose-300 hover:bg-rose-950 text-xs font-bold"
            >
              Borrar trazas{{ rangeFrom || rangeTo ? ' del rango' : '' }}
            </button>
          </div>
        </div>

        @if (summary(); as s) {
          <!-- KPIs -->
          <div class="grid grid-cols-2 md:grid-cols-6 gap-3">
            <div class="bg-zinc-950/60 border border-zinc-800 rounded-xl p-3">
              <p class="text-[10px] text-zinc-500 uppercase">Chequeos</p>
              <p class="text-xl font-black text-white">{{ s.total | number }}</p>
            </div>
            <div class="bg-zinc-950/60 border border-zinc-800 rounded-xl p-3">
              <p class="text-[10px] text-zinc-500 uppercase">% fallos</p>
              <p class="text-xl font-black" [class.text-rose-400]="s.failureRate > 0.05">
                {{ s.failureRate * 100 | number: '1.0-1' }} %
              </p>
            </div>
            <div class="bg-zinc-950/60 border border-zinc-800 rounded-xl p-3">
              <p class="text-[10px] text-zinc-500 uppercase">Cambios de estado</p>
              <p class="text-xl font-black text-white">{{ s.transitions }}</p>
            </div>
            <div class="bg-zinc-950/60 border border-zinc-800 rounded-xl p-3">
              <p class="text-[10px] text-zinc-500 uppercase">Latencia p50 / p95</p>
              <p class="text-xl font-black text-white">
                {{ s.latency.p50 ?? '—' }} / {{ s.latency.p95 ?? '—' }}
              </p>
            </div>
            <div class="bg-zinc-950/60 border border-zinc-800 rounded-xl p-3">
              <p class="text-[10px] text-zinc-500 uppercase">Recuperados en reintento</p>
              <p class="text-xl font-black text-white">{{ s.recoveredOnRetry }}</p>
            </div>
            <div class="bg-zinc-950/60 border border-zinc-800 rounded-xl p-3">
              <p class="text-[10px] text-zinc-500 uppercase">Alertas que se habrían enviado</p>
              <p class="text-xl font-black text-fuchsia-300">{{ s.wouldHaveNotified }}</p>
            </div>
          </div>

          <!-- Resumen automático -->
          <div class="bg-zinc-950/60 border border-zinc-800 rounded-xl p-4">
            <h4 class="text-xs font-bold text-zinc-400 uppercase tracking-widest mb-2">
              Resumen automático
            </h4>
            <ul class="space-y-1 text-sm text-zinc-200 list-disc pl-5">
              @for (i of s.insights; track $index) {
                <li>{{ i }}</li>
              }
            </ul>
          </div>

          <!-- Recomendaciones -->
          @if (s.recommendations.length) {
            <div class="bg-amber-500/5 border border-amber-500/30 rounded-xl p-4 space-y-2">
              <h4 class="text-xs font-bold text-amber-300 uppercase tracking-widest">
                Recomendaciones (se aplican solo si confirmas)
              </h4>
              @for (r of s.recommendations; track r.key) {
                <label class="flex items-start gap-2 text-sm text-zinc-200">
                  <input
                    type="checkbox"
                    [checked]="recoChecked().has(r.key)"
                    (change)="toggleReco(r.key)"
                    class="mt-1 rounded border-zinc-700"
                  />
                  <span
                    ><span class="font-bold">{{ r.title }}</span
                    ><span class="block text-[11px] text-zinc-500">{{ r.reason }}</span></span
                  >
                </label>
              }
              <button
                (click)="applyRecos(sel)"
                [disabled]="recoChecked().size === 0"
                class="px-3 py-1.5 rounded bg-amber-600 hover:bg-amber-500 disabled:bg-zinc-800 disabled:text-zinc-600 text-xs font-bold"
              >
                Aplicar seleccionadas al monitor
              </button>
            </div>
          }

          <!-- Línea de tiempo + tiempos por etapa -->
          <div class="bg-zinc-950/60 border border-zinc-800 rounded-xl p-3">
            <h4 class="text-xs font-bold text-zinc-400 uppercase tracking-widest mb-2">
              Línea de tiempo y tiempos por etapa (DNS / primer byte / total)
            </h4>
            <div #chart class="w-full h-72"></div>
          </div>

          <!-- Errores agrupados -->
          <div class="bg-zinc-950/60 border border-zinc-800 rounded-xl p-4">
            <h4 class="text-xs font-bold text-zinc-400 uppercase tracking-widest mb-2">
              Errores agrupados
            </h4>
            @if (s.errors.length === 0) {
              <p class="text-xs text-zinc-500">Sin errores en el período.</p>
            } @else {
              <table class="w-full text-xs">
                <thead class="text-zinc-500 text-[10px] uppercase">
                  <tr>
                    <th class="text-left p-1">Código</th>
                    <th class="text-right p-1">Cantidad</th>
                    <th class="text-left p-1">Primera / última</th>
                    <th class="text-left p-1">Mensaje de ejemplo y sugerencia</th>
                  </tr>
                </thead>
                <tbody>
                  @for (e of s.errors; track e.errorCode) {
                    <tr class="border-t border-zinc-900 align-top">
                      <td class="p-1 font-mono text-amber-300">{{ e.errorCode }}</td>
                      <td class="p-1 text-right">{{ e.count }}</td>
                      <td class="p-1 text-zinc-400 whitespace-nowrap">
                        {{ e.firstAt | date: 'dd/MM HH:mm' }} – {{ e.lastAt | date: 'dd/MM HH:mm' }}
                      </td>
                      <td class="p-1">
                        <p class="text-zinc-200 break-words">{{ e.sampleMsg }}</p>
                        <p class="text-[11px] text-sky-300">{{ e.hint }}</p>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            }
          </div>
        }

        <!-- Trazas -->
        <div class="bg-zinc-950/60 border border-zinc-800 rounded-xl p-4">
          <div class="flex items-center justify-between mb-2">
            <h4 class="text-xs font-bold text-zinc-400 uppercase tracking-widest">
              Trazas (más recientes primero)
            </h4>
            <span class="text-[11px] text-zinc-500">{{ traces().length }} cargadas</span>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full text-xs">
              <thead class="text-zinc-500 text-[10px] uppercase">
                <tr>
                  <th class="text-left p-1">Fecha</th>
                  <th class="text-left p-1">Estado</th>
                  <th class="text-left p-1">Código</th>
                  <th class="text-left p-1">Motivo</th>
                  <th class="text-right p-1">Latencia</th>
                  <th class="text-left p-1">Decisión de alerta</th>
                </tr>
              </thead>
              <tbody>
                @for (t of traces(); track $index) {
                  <tr
                    class="border-t border-zinc-900 hover:bg-zinc-900/50 cursor-pointer align-top"
                    (click)="detail.set(t)"
                  >
                    <td class="p-1 whitespace-nowrap text-zinc-400">
                      {{ t.timestamp | date: 'dd/MM HH:mm:ss' }}
                      @if (t.trigger === 'check-now') {
                        <span class="text-orange-400"> · manual</span>
                      }
                    </td>
                    <td class="p-1 font-bold" [style.color]="color(t.decision.status)">
                      {{ t.decision.status }}
                    </td>
                    <td class="p-1 font-mono text-amber-300">{{ t.result.errorCode ?? '' }}</td>
                    <td class="p-1 text-zinc-200 break-words max-w-md">{{ t.result.msg }}</td>
                    <td class="p-1 text-right">{{ t.result.ping ?? '—' }}</td>
                    <td class="p-1 text-[11px]" [class.text-fuchsia-300]="t.alert.wouldNotify">
                      {{ t.alert.wouldNotify ? 'Habría alertado ' + t.alert.eventType : '' }}
                      {{ t.alert.suppressedBy ? '(' + t.alert.suppressedBy + ')' : '' }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (hasMore()) {
            <button
              (click)="loadMoreTraces()"
              class="mt-2 px-3 py-1 rounded border border-zinc-700 hover:bg-zinc-800 text-xs"
            >
              Cargar más
            </button>
          }
        </div>
      }

      <!-- ======================= DETALLE DE UNA TRAZA / PROBAR AHORA ======================= -->
      @if (detail(); as d) {
        <div
          class="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          (click)="detail.set(null)"
        >
          <div
            class="bg-zinc-950 border border-zinc-800 rounded-2xl w-full max-w-4xl max-h-[90vh] overflow-y-auto p-5 space-y-4"
            (click)="$event.stopPropagation()"
          >
            <div class="flex items-start justify-between gap-3">
              <div>
                <h4 class="text-base font-bold text-white">
                  {{ d.trigger === 'check-now' ? 'Probar ahora' : 'Traza' }} —
                  {{ d.context['monitorName'] }}
                </h4>
                <p class="text-xs text-zinc-500">
                  {{ d.timestamp | date: 'dd/MM/yyyy HH:mm:ss' }} · {{ d.durationMs }} ms · motivo:
                  {{ d.context['reason'] }}
                </p>
              </div>
              <div class="flex gap-2">
                <button
                  (click)="copyTrace(d)"
                  class="px-2 py-1 rounded border border-zinc-700 text-xs"
                >
                  Copiar
                </button>
                <button
                  (click)="downloadTrace(d)"
                  class="px-2 py-1 rounded border border-zinc-700 text-xs"
                >
                  Descargar
                </button>
                <button (click)="detail.set(null)" class="px-2 py-1 rounded bg-zinc-800 text-xs">
                  Cerrar
                </button>
              </div>
            </div>
            <div class="grid md:grid-cols-2 gap-3 text-xs">
              <div class="rounded-xl border border-zinc-800 p-3 space-y-1">
                <p class="text-[10px] uppercase text-zinc-500">Resultado</p>
                <p class="text-lg font-black" [style.color]="color(d.decision.status)">
                  {{ d.decision.status }}
                </p>
                <p class="text-zinc-200 break-words">{{ d.result.msg }}</p>
                @if (d.result.errorCode) {
                  <p class="font-mono text-amber-300">{{ d.result.errorCode }}</p>
                }
                @if (detailHint()) {
                  <p class="text-sky-300">{{ detailHint() }}</p>
                }
                <p class="text-zinc-400">Regla: {{ d.decision.rule }}</p>
                <p class="text-zinc-400">
                  Alerta:
                  {{
                    d.alert.wouldNotify
                      ? 'habría notificado ' +
                        d.alert.eventType +
                        ' por ' +
                        d.alert.channels +
                        ' canal(es)'
                      : 'no'
                  }}{{ d.alert.suppressedBy ? ' — ' + d.alert.suppressedBy : '' }}
                </p>
                @if (d.network.checked) {
                  <p class="text-zinc-400">
                    Diagnóstico de Internet:
                    {{ d.network.localNetworkDown ? 'posible corte (ISP Outage)' : 'OK' }}
                  </p>
                }
              </div>
              <div class="rounded-xl border border-zinc-800 p-3 space-y-1">
                <p class="text-[10px] uppercase text-zinc-500">Etapas</p>
                @for (st of stages(d); track st.label) {
                  <div class="flex justify-between gap-2 border-b border-zinc-900 py-0.5">
                    <span class="text-zinc-400">{{ st.label }}</span
                    ><span class="text-zinc-100 text-right break-all">{{ st.value }}</span>
                  </div>
                }
              </div>
            </div>
            <details class="text-xs" open>
              <summary class="cursor-pointer text-zinc-400 font-bold">
                Log en bruto (verbose)
              </summary>
              @if (rawLog(d); as logText) {
                <div class="mt-2 space-y-1.5">
                  <div class="flex justify-end">
                    <button
                      (click)="copyRawLog(d)"
                      class="px-2 py-0.5 rounded border border-zinc-700 hover:bg-zinc-800 text-[11px] text-zinc-300"
                    >
                      Copiar log
                    </button>
                  </div>
                  <pre
                    class="bg-black/80 border border-zinc-800 rounded-xl p-3 overflow-x-auto max-h-80 overflow-y-auto font-mono text-[11px] leading-relaxed text-emerald-200/90 whitespace-pre-wrap break-all"
                    >{{ logText }}</pre>
                </div>
              } @else {
                <p class="mt-2 text-zinc-500">
                  Esta traza es anterior al log en bruto; las nuevas trazas ya lo incluyen.
                </p>
              }
            </details>
            <details class="text-xs">
              <summary class="cursor-pointer text-zinc-400 font-bold">
                Traza completa (JSON)
              </summary>
              <pre
                class="mt-2 bg-black/60 border border-zinc-800 rounded-xl p-3 overflow-x-auto text-[11px] text-zinc-300 whitespace-pre-wrap break-all"
                >{{ d | json }}</pre>
            </details>
          </div>
        </div>
      }
    </div>
  `,
})
export class DebugPanelComponent implements OnInit, OnDestroy {
  private readonly debug = inject(DebugService);
  private readonly monitorService = inject(MonitorService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly files = inject(FileDownloadService);

  @ViewChild('chart') chartRef?: ElementRef<HTMLDivElement>;
  private chart?: echarts.ECharts;
  private resizeObserver?: ResizeObserver;

  readonly durations = DEBUG_DURATION_OPTIONS;
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly rows = signal<DebugMonitorOverview[]>([]);
  readonly totalTraces = signal(0);
  readonly withoutAlerts = signal(0);
  readonly checked = signal<Set<string>>(new Set());
  readonly selected = signal<DebugMonitorOverview | null>(null);
  readonly summary = signal<DebugSummary | null>(null);
  readonly traces = signal<DebugTrace[]>([]);
  readonly hasMore = signal(false);
  readonly detail = signal<DebugTrace | null>(null);
  readonly detailHint = signal<string | null>(null);
  readonly recoChecked = signal<Set<string>>(new Set());

  readonly groups = computed(() =>
    Array.from(
      new Set(
        this.monitorService
          .monitors()
          .map((m) => m.group)
          .filter((g): g is string => !!g),
      ),
    ).sort(),
  );

  bulkGroup = '';
  bulkDuration: DebugDuration = '36h';
  exportFormat: DebugExportFormat = 'json';
  exportBody = false;
  rangeFrom = '';
  rangeTo = '';

  ngOnInit(): void {
    this.refresh();
    if (this.monitorService.monitors().length === 0) this.monitorService.loadMonitors().subscribe();
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
    this.chart?.dispose();
  }

  refresh(): void {
    this.loading.set(true);
    this.debug.overview().subscribe({
      next: (o) => {
        this.rows.set(o.monitors);
        this.totalTraces.set(o.totalTraces);
        this.withoutAlerts.set(o.withoutAlerts);
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        this.toast.show(extractApiErrorMessage(err, 'No se pudo cargar el modo debug.'));
      },
    });
  }

  color(status: string): string {
    return TRACE_STATUS_COLORS[status] ?? '#a1a1aa';
  }

  toggleCheck(id: string): void {
    const next = new Set(this.checked());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.checked.set(next);
  }

  toggleReco(key: string): void {
    const next = new Set(this.recoChecked());
    if (next.has(key)) next.delete(key);
    else next.add(key);
    this.recoChecked.set(next);
  }

  bulk(enabled: boolean): void {
    if (!this.bulkGroup) return;
    const run = () =>
      this.debug
        .bulkSetDebug({
          group: this.bulkGroup,
          enabled,
          duration: enabled ? this.bulkDuration : undefined,
        })
        .subscribe({
          next: (r) => {
            this.toast.show(
              `${enabled ? 'Debug activado' : 'Debug desactivado'} en ${r.updated} monitor(es) del grupo ${this.bulkGroup}.`,
            );
            this.monitorService.loadMonitors().subscribe();
            this.refresh();
          },
          error: (err) =>
            this.toast.show(
              extractApiErrorMessage(err, 'No se pudo cambiar el modo debug del grupo.'),
            ),
        });
    if (enabled) {
      this.confirm.ask(
        'Activar modo debug',
        `Los monitores del grupo "${this.bulkGroup}" dejarán de enviar alertas mientras estén en debug. ¿Continuar?`,
        run,
      );
    } else run();
  }

  extend(r: DebugMonitorOverview, duration: DebugDuration): void {
    if (!duration) return;
    this.debug.setDebug(r.id, true, duration).subscribe({
      next: () => {
        this.toast.show(
          `Modo debug de ${r.name}: ${this.durations.find((d) => d.value === duration)?.label}.`,
        );
        this.monitorService.loadMonitors().subscribe();
        this.refresh();
      },
      error: (err) =>
        this.toast.show(extractApiErrorMessage(err, 'No se pudo extender el modo debug.')),
    });
  }

  disable(r: DebugMonitorOverview): void {
    this.confirm.ask(
      'Desactivar modo debug',
      `${r.name} volverá a enviar alertas y a contar en el uptime. Sus ${r.traceCount} trazas se conservan (puedes borrarlas desde el análisis).`,
      () =>
        this.debug.setDebug(r.id, false).subscribe({
          next: () => {
            this.toast.show(`Modo debug desactivado en ${r.name}.`);
            this.monitorService.loadMonitors().subscribe();
            this.refresh();
          },
          error: (err) =>
            this.toast.show(extractApiErrorMessage(err, 'No se pudo desactivar el modo debug.')),
        }),
    );
  }

  // ---------------- análisis ----------------

  open(r: DebugMonitorOverview): void {
    this.selected.set(r);
    this.rangeFrom = '';
    this.rangeTo = '';
    this.loadAnalysis();
  }

  close(): void {
    this.resizeObserver?.disconnect();
    this.chart?.dispose();
    this.chart = undefined;
    this.selected.set(null);
    this.summary.set(null);
    this.traces.set([]);
    this.refresh();
  }

  private range(): DebugRange {
    return {
      from: this.rangeFrom ? new Date(this.rangeFrom).toISOString() : undefined,
      to: this.rangeTo ? new Date(this.rangeTo).toISOString() : undefined,
    };
  }

  loadAnalysis(): void {
    const sel = this.selected();
    if (!sel) return;
    this.recoChecked.set(new Set());
    this.debug.summary(sel.id, this.range()).subscribe({
      next: (s) => {
        this.summary.set(s);
        setTimeout(() => this.renderChart(s), 0);
      },
      error: (err) =>
        this.toast.show(extractApiErrorMessage(err, 'No se pudo cargar el análisis.')),
    });
    this.debug.traces(sel.id, { ...this.range(), limit: 200 }).subscribe({
      next: (t) => {
        this.traces.set(t);
        this.hasMore.set(t.length === 200);
      },
    });
  }

  loadMoreTraces(): void {
    const sel = this.selected();
    const last = this.traces().at(-1);
    if (!sel || !last) return;
    this.debug.traces(sel.id, { ...this.range(), limit: 200, before: last.timestamp }).subscribe({
      next: (t) => {
        this.traces.set([...this.traces(), ...t]);
        this.hasMore.set(t.length === 200);
      },
    });
  }

  private renderChart(s: DebugSummary): void {
    const el = this.chartRef?.nativeElement;
    if (!el) return;
    this.chart ??= echarts.init(el, undefined, { renderer: 'canvas' });
    if (!this.resizeObserver) {
      this.resizeObserver = new ResizeObserver(() => this.chart?.resize());
      this.resizeObserver.observe(el);
    }
    const t = s.series.map((p) => p.t);
    this.chart.setOption(
      {
        backgroundColor: 'transparent',
        tooltip: { trigger: 'axis' },
        legend: {
          textStyle: { color: '#a1a1aa' },
          data: ['Estado', 'DNS (ms)', 'Primer byte (ms)', 'Total (ms)', 'Conexiones abiertas'],
        },
        grid: { left: 50, right: 50, top: 40, bottom: 40 },
        xAxis: {
          type: 'category',
          data: t,
          axisLabel: {
            color: '#71717a',
            formatter: (v: string) =>
              new Date(v).toLocaleString([], {
                day: '2-digit',
                month: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
              }),
          },
        },
        yAxis: [
          {
            type: 'value',
            name: 'ms',
            axisLabel: { color: '#71717a' },
            splitLine: { lineStyle: { color: '#27272a' } },
          },
          {
            type: 'value',
            name: 'conex.',
            axisLabel: { color: '#71717a' },
            splitLine: { show: false },
          },
        ],
        dataZoom: [{ type: 'inside' }, { type: 'slider', height: 14, bottom: 8 }],
        series: [
          {
            name: 'Estado',
            type: 'scatter',
            symbolSize: 7,
            data: s.series.map((p) => ({
              value: p.ping ?? 0,
              itemStyle: { color: this.color(p.status) },
              status: p.status,
            })),
            tooltip: {
              formatter: (x: TooltipParam) =>
                `${(x.data as { status?: string }).status ?? ''} · ${x.value} ms`,
            },
          },
          {
            name: 'DNS (ms)',
            type: 'line',
            showSymbol: false,
            data: s.series.map((p) => p.dnsMs),
            itemStyle: { color: '#38bdf8' },
          },
          {
            name: 'Primer byte (ms)',
            type: 'line',
            showSymbol: false,
            data: s.series.map((p) => p.ttfbMs),
            itemStyle: { color: '#a78bfa' },
          },
          {
            name: 'Total (ms)',
            type: 'line',
            showSymbol: false,
            data: s.series.map((p) => p.totalMs),
            itemStyle: { color: '#f97316' },
          },
          {
            name: 'Conexiones abiertas',
            type: 'line',
            step: 'end',
            yAxisIndex: 1,
            showSymbol: false,
            data: s.series.map((p) => p.connections),
            itemStyle: { color: '#e879f9' },
          },
        ],
      },
      true,
    );
  }

  applyRecos(sel: DebugMonitorOverview): void {
    const keys = [...this.recoChecked()];
    this.confirm.ask(
      'Aplicar recomendaciones',
      `Se modificará la configuración de ${sel.name}. ¿Confirmas?`,
      () =>
        this.debug.applyRecommendations(sel.id, keys).subscribe({
          next: () => {
            this.toast.show('Recomendaciones aplicadas al monitor.');
            this.monitorService.loadMonitors().subscribe();
            this.loadAnalysis();
          },
          error: (err) =>
            this.toast.show(
              extractApiErrorMessage(err, 'No se pudieron aplicar las recomendaciones.'),
            ),
        }),
    );
  }

  checkNow(sel: DebugMonitorOverview): void {
    this.busy.set(true);
    this.debug.checkNow(sel.id).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.detailHint.set(r.hint);
        this.detail.set(r.trace);
        if (sel.debugActive) this.loadAnalysis();
      },
      error: (err) => {
        this.busy.set(false);
        this.toast.show(extractApiErrorMessage(err, 'No se pudo ejecutar la prueba.'));
      },
    });
  }

  stages(d: DebugTrace): { label: string; value: string }[] {
    return describeTraceStages(d);
  }

  rawLog(d: DebugTrace): string {
    return extractRawDebugLog(d);
  }

  copyRawLog(d: DebugTrace): void {
    const text = extractRawDebugLog(d);
    if (!text) return;
    void navigator.clipboard?.writeText(text).then(() => this.toast.show('Log en bruto copiado.'));
  }

  copyTrace(d: DebugTrace): void {
    void navigator.clipboard
      ?.writeText(JSON.stringify(d, null, 2))
      .then(() => this.toast.show('Traza copiada.'));
  }

  downloadTrace(d: DebugTrace): void {
    this.files.downloadText(
      JSON.stringify(d, null, 2),
      'application/json',
      `azkin-traza-${new Date(d.timestamp).toISOString()}.json`,
    );
  }

  // ---------------- exportar / borrar ----------------

  private withSizeCheck(monitorIds: string[] | null, range: DebugRange, run: () => void): void {
    this.debug.count(monitorIds, range, this.exportBody).subscribe({
      next: (c) => {
        if (c.count === 0) {
          this.toast.show('No hay trazas para exportar en ese rango.');
          return;
        }
        if (c.large) {
          const mb = (c.estimatedBytes / 1024 / 1024).toFixed(0);
          this.confirm.ask(
            'Exportación grande',
            `Son ${c.count.toLocaleString()} trazas (~${mb} MB). ¿Generar el archivo igual?`,
            run,
          );
        } else run();
      },
      error: (err) =>
        this.toast.show(
          extractApiErrorMessage(err, 'No se pudo calcular el tamaño de la exportación.'),
        ),
    });
  }

  exportOne(sel: DebugMonitorOverview): void {
    const range = this.range();
    this.withSizeCheck([sel.id], range, () => {
      this.busy.set(true);
      this.debug.exportMonitor(sel.id, this.exportFormat, range, this.exportBody).subscribe({
        next: (blob) => {
          this.busy.set(false);
          this.files.downloadFileBlob(
            blob,
            `azkin-debug-${sel.name.replace(/[^a-zA-Z0-9._-]+/g, '_')}.${this.exportFormat}`,
          );
        },
        error: (err) => {
          this.busy.set(false);
          this.toast.show(extractApiErrorMessage(err, 'No se pudo exportar.'));
        },
      });
    });
  }

  exportSelected(): void {
    const ids = [...this.checked()];
    this.withSizeCheck(ids.length ? ids : null, {}, () => {
      this.busy.set(true);
      this.debug
        .exportMany(ids.length ? ids : 'all', this.exportFormat, {}, this.exportBody)
        .subscribe({
          next: (blob) => {
            this.busy.set(false);
            this.files.downloadFileBlob(
              blob,
              `azkin-debug-${new Date().toISOString().slice(0, 10)}.zip`,
            );
          },
          error: (err) => {
            this.busy.set(false);
            this.toast.show(extractApiErrorMessage(err, 'No se pudo exportar.'));
          },
        });
    });
  }

  deleteRange(sel: DebugMonitorOverview): void {
    const range = this.range();
    this.debug.count([sel.id], range).subscribe((c) => {
      const scope = range.from || range.to ? 'del rango elegido' : 'de este monitor';
      this.confirm.ask(
        'Borrar trazas',
        `Se borrarán ${c.count.toLocaleString()} trazas ${scope}. No se puede deshacer — exporta antes si las necesitas. El modo debug no cambia.`,
        () =>
          this.debug.deleteTraces(sel.id, range).subscribe({
            next: (r) => {
              this.toast.show(`${r.deleted} trazas borradas.`);
              this.loadAnalysis();
            },
            error: (err) =>
              this.toast.show(extractApiErrorMessage(err, 'No se pudieron borrar las trazas.')),
          }),
      );
    });
  }

  deleteAll(): void {
    this.debug.count(null).subscribe((c) => {
      this.confirm.ask(
        'Borrar TODAS las trazas',
        `Se borrarán ${c.count.toLocaleString()} trazas de todos los monitores. No se puede deshacer — exporta antes si las necesitas.`,
        () =>
          this.debug.deleteTraces(null).subscribe({
            next: (r) => {
              this.toast.show(`${r.deleted} trazas borradas.`);
              this.refresh();
            },
            error: (err) =>
              this.toast.show(extractApiErrorMessage(err, 'No se pudieron borrar las trazas.')),
          }),
      );
    });
  }
}
