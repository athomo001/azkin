// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import {
  Component,
  OnInit,
  inject,
  input,
  output,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { DebugService, DebugTrace } from '../../core/services/debug.service';
import {
  describeTraceStages,
  extractRawDebugLog,
  TRACE_STATUS_COLORS,
} from '../../core/utils/debug-trace.util';
import { extractApiErrorMessage } from '../../core/utils/api-error.util';

/**
 * "Probar ahora". Ejecuta el chequeo del monitor una vez y muestra el detalle por etapa,
 * el código de error y la sugerencia. No guarda heartbeat ni envía alertas.
 */
@Component({
  selector: 'app-check-now-modal',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      (click)="closed.emit()"
    >
      <div
        class="bg-zinc-950 border border-zinc-800 rounded-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto p-5 space-y-4"
        (click)="$event.stopPropagation()"
      >
        <div class="flex items-start justify-between gap-3">
          <div>
            <h4 class="text-base font-bold text-white">Probar ahora — {{ monitorName() }}</h4>
            <p class="text-xs text-zinc-500">
              Chequeo único de diagnóstico: no guarda historial ni envía alertas.
            </p>
          </div>
          <div class="flex gap-2">
            <button
              (click)="run()"
              [disabled]="loading()"
              class="px-3 py-1.5 rounded bg-orange-600 hover:bg-orange-500 disabled:bg-zinc-800 text-xs font-bold"
            >
              {{ loading() ? 'Probando…' : 'Repetir' }}
            </button>
            <button (click)="closed.emit()" class="px-3 py-1.5 rounded bg-zinc-800 text-xs">
              Cerrar
            </button>
          </div>
        </div>

        @if (loading()) {
          <p class="text-sm text-zinc-400">Ejecutando el chequeo…</p>
        } @else if (error()) {
          <p class="text-sm text-rose-400">{{ error() }}</p>
        } @else if (trace(); as d) {
          <div class="rounded-xl border border-zinc-800 p-4 space-y-1">
            <p class="text-2xl font-black" [style.color]="color(d.decision.status)">
              {{ d.decision.status }}
            </p>
            <p class="text-sm text-zinc-200 break-words">{{ d.result.msg }}</p>
            <p class="text-xs text-zinc-500">{{ d.durationMs }} ms · {{ d.decision.rule }}</p>
            @if (d.result.errorCode) {
              <p class="text-xs font-mono text-amber-300 mt-2">{{ d.result.errorCode }}</p>
            }
            @if (hint()) {
              <p
                class="text-xs text-sky-300 bg-sky-500/10 border border-sky-500/20 rounded-lg px-3 py-2 mt-1"
              >
                {{ hint() }}
              </p>
            }
          </div>
          <div class="rounded-xl border border-zinc-800 p-4 text-xs">
            <p class="text-[10px] uppercase text-zinc-500 mb-2">Detalle por etapa</p>
            @for (st of stages(); track st.label) {
              <div class="flex justify-between gap-3 border-b border-zinc-900 py-1">
                <span class="text-zinc-400 whitespace-nowrap">{{ st.label }}</span>
                <span class="text-zinc-100 text-right break-all">{{ st.value }}</span>
              </div>
            }
          </div>
          @if (rawLog(); as logText) {
            <details class="text-xs" open>
              <summary class="cursor-pointer text-zinc-400 font-bold">
                Log en bruto (verbose)
              </summary>
              <div class="mt-2 space-y-1.5">
                <div class="flex justify-end">
                  <button
                    (click)="copyRawLog()"
                    class="px-2 py-0.5 rounded border border-zinc-700 hover:bg-zinc-800 text-[11px] text-zinc-300"
                  >
                    {{ copiedLog() ? 'Copiado' : 'Copiar log' }}
                  </button>
                </div>
                <pre
                  class="bg-black/80 border border-zinc-800 rounded-xl p-3 overflow-x-auto max-h-72 overflow-y-auto font-mono text-[11px] leading-relaxed text-emerald-200/90 whitespace-pre-wrap break-all"
                  >{{ logText }}</pre>
              </div>
            </details>
          }
        }
      </div>
    </div>
  `,
})
export class CheckNowModalComponent implements OnInit {
  private readonly debug = inject(DebugService);
  readonly monitorId = input.required<string>();
  readonly monitorName = input<string>('');
  readonly closed = output<void>();

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly trace = signal<DebugTrace | null>(null);
  readonly hint = signal<string | null>(null);
  readonly stages = signal<{ label: string; value: string }[]>([]);
  readonly rawLog = signal<string>('');
  readonly copiedLog = signal(false);

  ngOnInit(): void {
    this.run();
  }

  color(status: string): string {
    return TRACE_STATUS_COLORS[status] ?? '#a1a1aa';
  }

  copyRawLog(): void {
    const text = this.rawLog();
    if (!text) return;
    void navigator.clipboard?.writeText(text).then(() => {
      this.copiedLog.set(true);
      setTimeout(() => this.copiedLog.set(false), 1500);
    });
  }

  run(): void {
    this.loading.set(true);
    this.error.set(null);
    this.copiedLog.set(false);
    this.debug.checkNow(this.monitorId()).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.trace.set(r.trace);
        this.hint.set(r.hint);
        this.stages.set(describeTraceStages(r.trace));
        this.rawLog.set(extractRawDebugLog(r.trace));
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(extractApiErrorMessage(err, 'No se pudo ejecutar la prueba.'));
      },
    });
  }
}
