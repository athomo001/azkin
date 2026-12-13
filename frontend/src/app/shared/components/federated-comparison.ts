// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  Component,
  ElementRef,
  ViewChild,
  effect,
  inject,
  input,
  signal,
  OnDestroy,
  ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import * as echarts from 'echarts';
import {
  FederationService,
  IFederatedComparisonResult,
} from '../../core/services/federation.service';
import { BadgeStatusComponent } from './badge-status';
import { TooltipParam, tooltipParams } from '../charts/tooltip-params';

type MonitorStatusLabel = 'UP' | 'DOWN' | 'PENDING' | 'MAINTENANCE' | 'DEGRADED';

function statusLabel(status: number | null): MonitorStatusLabel {
  switch (status) {
    case 0:
      return 'DOWN';
    case 1:
      return 'UP';
    case 3:
      return 'MAINTENANCE';
    case 4:
      return 'DEGRADED';
    default:
      return 'PENDING';
  }
}

interface RangeOption {
  label: string;
  durationMs: number;
}

/** Frecuencia de refresco automático mientras el panel está montado, para que el gráfico no quede
 * congelado con el snapshot del primer fetch. */
const AUTO_REFRESH_MS = 30 * 1000;

/**
 * Componente de Comparación Visual Multi-Nodo.
 * Muestra el gráfico comparativo en tiempo real con las curvas de latencia de cada nodo federado
 * simultáneamente en el mismo eje de tiempo.
 */
@Component({
  selector: 'app-federated-comparison',
  standalone: true,
  imports: [CommonModule, BadgeStatusComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (result() && (result()!.regions.length > 0 || hasData())) {
      <div
        class="bg-zinc-900/30 border border-orange-500/30 rounded-2xl p-5 space-y-4 shadow-xl backdrop-blur-sm"
      >
        <!-- Cabecera del Gráfico Multi-Nodo -->
        <div class="flex items-center justify-between border-b border-zinc-800/80 pb-3">
          <div class="flex items-center gap-2.5">
            <div
              class="p-2 bg-orange-500/10 border border-orange-500/20 rounded-xl text-orange-400"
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
                  d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0 0a8.949 8.949 0 0 0 4.951-1.488A3.987 3.987 0 0 0 13 16h-2a3.987 3.987 0 0 0-3.951 3.512A8.949 8.949 0 0 0 12 21Zm3-11a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"
                />
              </svg>
            </div>
            <div>
              <h4
                class="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2"
              >
                Comparativa Latencia Multi-Nodo
                <span
                  class="px-2 py-0.5 rounded-full bg-orange-500/20 text-orange-400 border border-orange-500/30 text-[9px] font-mono"
                >
                  {{ 1 + result()!.regions.length }} Nodos Activos
                </span>
              </h4>
              <p class="text-[10px] text-zinc-500 mt-0.5">
                Monitoreo distribuido simultáneo en el mismo gráfico
              </p>
            </div>
          </div>

          <div class="flex items-center gap-2">
            <div class="flex gap-1 bg-zinc-950/80 rounded-xl p-1 border border-zinc-800">
              <button
                (click)="view.set('region')"
                [class]="
                  view() === 'region'
                    ? 'bg-orange-600 text-white shadow-md'
                    : 'text-zinc-400 hover:text-white'
                "
                class="px-3 py-1 rounded-lg text-[10px] font-bold transition-all"
              >
                Por Nodo
              </button>
              <button
                (click)="view.set('combined')"
                [class]="
                  view() === 'combined'
                    ? 'bg-orange-600 text-white shadow-md'
                    : 'text-zinc-400 hover:text-white'
                "
                class="px-3 py-1 rounded-lg text-[10px] font-bold transition-all"
              >
                Estado Combinado
              </button>
            </div>
          </div>
        </div>

        <!-- Selector de rango del historial (mismo set que el gráfico principal de latencia) -->
        <div class="flex flex-wrap gap-1">
          @for (opt of rangeOptions; track opt.durationMs) {
            <button
              (click)="onSelectRange(opt.durationMs)"
              class="px-2 py-1 rounded-md border text-[10px] font-black tracking-wide transition-colors"
              [class]="
                selectedRangeMs() === opt.durationMs
                  ? 'border-orange-500/50 bg-orange-500/15 text-orange-300'
                  : 'border-zinc-800 bg-zinc-950/40 text-zinc-500 hover:text-zinc-300'
              "
            >
              {{ opt.label }}
            </button>
          }
        </div>

        <!-- Contenedor del Gráfico ECharts Multi-Línea -->
        <div class="relative bg-zinc-950/60 border border-zinc-850 rounded-xl p-3">
          <div #chartContainer class="w-full h-48"></div>
        </div>

        <!-- Tabla resumen de Nodos -->
        @if (view() === 'region') {
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
            <!-- Este Servidor -->
            <div
              class="bg-zinc-950/80 border border-emerald-500/30 rounded-xl p-3 flex items-center justify-between"
            >
              <div>
                <span class="text-[10px] text-emerald-400 font-bold uppercase tracking-wider block"
                  >Nodo Local (Este servidor)</span
                >
                <span class="text-sm font-black text-white mt-0.5 block">
                  {{ result()!.local.ping !== null ? result()!.local.ping + ' ms' : '--' }}
                </span>
              </div>
              <app-badge-status [status]="labelFor(result()!.local.status)" />
            </div>

            <!-- Nodos Remotos -->
            @for (r of result()!.regions; track r.linkId; let idx = $index) {
              <div
                class="bg-zinc-950/80 border border-cyan-500/30 rounded-xl p-3 flex items-center justify-between"
              >
                <div>
                  <span
                    class="text-[10px] text-cyan-400 font-bold uppercase tracking-wider block truncate max-w-[140px]"
                    >{{ r.federatedInstanceLabel }}</span
                  >
                  <span class="text-sm font-black text-white mt-0.5 block">
                    {{ r.ping !== null ? r.ping + ' ms' : '--' }}
                  </span>
                </div>
                <app-badge-status [status]="labelFor(r.status)" />
              </div>
            }
          </div>
        } @else {
          <div
            class="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3 flex items-center justify-between text-xs"
          >
            <span class="text-zinc-400 font-medium">
              Estado unificado del servicio ({{ 1 + result()!.regions.length }} regiones)
            </span>
            <app-badge-status [status]="labelFor(result()!.combinedStatus)" />
          </div>
        }
      </div>
    }
  `,
})
export class FederatedComparisonComponent implements OnDestroy {
  readonly monitorId = input.required<string>();

  @ViewChild('chartContainer') chartContainer?: ElementRef<HTMLDivElement>;

  private readonly federation = inject(FederationService);
  readonly view = signal<'region' | 'combined'>('region');
  readonly result = signal<IFederatedComparisonResult | null>(null);
  readonly hasData = signal<boolean>(false);

  readonly rangeOptions: RangeOption[] = [
    { label: '5m', durationMs: 5 * 60 * 1000 },
    { label: '30m', durationMs: 30 * 60 * 1000 },
    { label: '1h', durationMs: 60 * 60 * 1000 },
    { label: '3h', durationMs: 3 * 60 * 60 * 1000 },
    { label: '6h', durationMs: 6 * 60 * 60 * 1000 },
    { label: '12h', durationMs: 12 * 60 * 60 * 1000 },
    { label: '24h', durationMs: 24 * 60 * 60 * 1000 },
    { label: '48h', durationMs: 48 * 60 * 60 * 1000 },
    { label: '7d', durationMs: 7 * 24 * 60 * 60 * 1000 },
    { label: '30d', durationMs: 30 * 24 * 60 * 60 * 1000 },
  ];
  readonly selectedRangeMs = signal(this.rangeOptions[1].durationMs);

  private chartInstance: echarts.ECharts | null = null;
  private resizeObserver?: ResizeObserver;
  private historyTimestamps: string[] = [];
  private localHistory: (number | null)[] = [];
  private regionHistories: Map<string, (number | null)[]> = new Map();
  private refreshTimer?: ReturnType<typeof setInterval>;

  constructor() {
    effect(() => {
      const id = this.monitorId();
      // Registrar dependencia reactiva: cambiar el rango debe volver a pedir datos.
      this.selectedRangeMs();
      this.fetchComparison(id);
    });

    // El fetch inicial trae un snapshot; sin refresco periódico el gráfico queda "congelado" con
    // ese snapshot para siempre mientras el panel sigue montado.
    this.refreshTimer = setInterval(() => this.fetchComparison(this.monitorId()), AUTO_REFRESH_MS);
  }

  private fetchComparison(id: string | undefined): void {
    if (!id) {
      this.result.set(null);
      this.hasData.set(false);
      return;
    }

    this.federation.getComparison(id, this.selectedRangeMs()).subscribe({
      next: (data) => {
        this.result.set(data);
        this.hasData.set(true);
        this.updateHistoryData(data);
        setTimeout(() => this.renderChart(), 50);
      },
      error: () => {
        this.result.set(null);
        this.hasData.set(false);
      },
    });
  }

  onSelectRange(durationMs: number): void {
    if (this.selectedRangeMs() === durationMs) return;
    // Un rango nuevo no debe mezclar timestamps del rango anterior.
    this.historyTimestamps = [];
    this.localHistory = [];
    this.regionHistories = new Map();
    this.selectedRangeMs.set(durationMs);
  }

  private updateHistoryData(data: IFederatedComparisonResult): void {
    if (data.localHistory && data.localHistory.length > 0) {
      this.historyTimestamps = data.localHistory.map((h) =>
        new Date(h.timestamp).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      );
      this.localHistory = data.localHistory.map((h) => h.ping);

      for (const r of data.regions) {
        if (r.history && r.history.length > 0) {
          const rPings = r.history.map((h) => h.ping);
          this.regionHistories.set(r.federatedInstanceLabel, rPings);
        } else {
          this.regionHistories.set(r.federatedInstanceLabel, [r.ping]);
        }
      }
    } else {
      const now = new Date();
      const timeStr = now.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      if (this.historyTimestamps.length > 20) {
        this.historyTimestamps.shift();
        this.localHistory.shift();
        for (const v of this.regionHistories.values()) {
          v.shift();
        }
      }

      this.historyTimestamps.push(timeStr);
      this.localHistory.push(data.local.ping);

      for (const r of data.regions) {
        if (!this.regionHistories.has(r.federatedInstanceLabel)) {
          this.regionHistories.set(
            r.federatedInstanceLabel,
            new Array(this.historyTimestamps.length - 1).fill(null),
          );
        }
        this.regionHistories.get(r.federatedInstanceLabel)!.push(r.ping);
      }
    }
  }

  private isChartElementReady(el: HTMLDivElement): boolean {
    return el.clientWidth > 0 && el.clientHeight > 0;
  }

  private renderChart(): void {
    if (!this.chartContainer?.nativeElement) return;
    const el = this.chartContainer.nativeElement;
    if (!this.isChartElementReady(el)) {
      setTimeout(() => this.renderChart(), 16);
      return;
    }

    // El panel entero vive detrás de un @if que puede desmontarse (p.ej. si un refresh de 30s
    // falla) y remontarse con un <div> nuevo. Si eso pasa, `chartInstance` queda apuntando a un
    // nodo DOM desconectado: setOption() sigue "funcionando" internamente pero no se ve nada.
    if (this.chartInstance && this.chartInstance.getDom() !== el) {
      this.resizeObserver?.disconnect();
      this.chartInstance.dispose();
      this.chartInstance = null;
    }

    if (!this.chartInstance) {
      this.chartInstance = echarts.init(el);
      // Si el contenedor aún no tenía su tamaño final al inicializar, ECharts mide 0x0 y las
      // líneas quedan invisibles aunque los datos se sigan actualizando en cada refresh.
      this.resizeObserver = new ResizeObserver(() => this.chartInstance?.resize());
      this.resizeObserver.observe(el);
    }

    const data = this.result();
    if (!data) return;

    const colors = ['#f97316', '#06b6d4', '#a855f7', '#10b981', '#ec4899'];
    const seriesList: echarts.LineSeriesOption[] = [];

    // Serie Nodo Local
    seriesList.push({
      name: 'Este servidor (Local)',
      type: 'line',
      smooth: true,
      data: this.localHistory.length > 0 ? this.localHistory : [data.local.ping],
      itemStyle: { color: colors[0] },
      lineStyle: { width: 3 },
      areaStyle: {
        color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
          { offset: 0, color: 'rgba(249, 115, 22, 0.35)' },
          { offset: 1, color: 'rgba(249, 115, 22, 0.0)' },
        ]),
      },
    });

    // Series Nodos Remotos
    data.regions.forEach((r, idx) => {
      const color = colors[(idx + 1) % colors.length];
      const hist = this.regionHistories.get(r.federatedInstanceLabel) || [r.ping];
      seriesList.push({
        name: r.federatedInstanceLabel,
        type: 'line',
        smooth: true,
        data: hist,
        itemStyle: { color },
        lineStyle: { width: 2.5 },
      });
    });

    const labels =
      this.historyTimestamps.length > 0
        ? this.historyTimestamps
        : [new Date().toLocaleTimeString()];

    const option: echarts.EChartsOption = {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        backgroundColor: '#09090b',
        borderColor: '#27272a',
        textStyle: { color: '#ffffff', fontSize: 11 },
        formatter: (raw: TooltipParam | TooltipParam[]) => {
          const params = tooltipParams(raw);
          let res = `<div class="font-bold border-b border-zinc-800 pb-1 mb-1 text-zinc-400">${params[0]?.axisValue || ''}</div>`;
          params.forEach((item) => {
            const val =
              item.value !== null && item.value !== undefined
                ? `${item.value} ms`
                : 'Sin respuesta';
            res += `<div class="flex items-center justify-between gap-4 py-0.5 text-xs">
              <span style="color: ${item.color}">${item.seriesName}:</span>
              <span class="font-mono font-bold text-white">${val}</span>
            </div>`;
          });
          return res;
        },
      },
      legend: {
        top: 0,
        textStyle: { color: '#a1a1aa', fontSize: 10 },
      },
      grid: {
        top: 30,
        bottom: 25,
        left: 40,
        right: 20,
      },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { lineStyle: { color: '#27272a' } },
        axisLabel: { color: '#71717a', fontSize: 9 },
      },
      yAxis: {
        type: 'value',
        name: 'ms',
        nameTextStyle: { color: '#71717a', fontSize: 9 },
        axisLine: { lineStyle: { color: '#27272a' } },
        splitLine: { lineStyle: { color: '#18181b', type: 'dashed' } },
        axisLabel: { color: '#71717a', fontSize: 9 },
      },
      series: seriesList,
    };

    this.chartInstance.setOption(option);
    this.chartInstance.resize();
  }

  labelFor(status: number | null): MonitorStatusLabel {
    return statusLabel(status);
  }

  ngOnDestroy(): void {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
    }
    this.resizeObserver?.disconnect();
    if (this.chartInstance) {
      this.chartInstance.dispose();
      this.chartInstance = null;
    }
  }
}
