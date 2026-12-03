// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { NgZone } from '@angular/core';
import type * as echarts from 'echarts';

export interface RunnerPoint {
  ts: number;
  y: number;
}

export interface RunnerInput {
  id: string;
  seriesName: string;
  gifUrl: string;
  status: 'UP' | 'DOWN' | 'PENDING' | 'MAINTENANCE' | 'DEGRADED';
  points: RunnerPoint[];
}

interface RunnerMotionState {
  u: number;
  baseSpeed: number;
  freq: number;
  phase: number;
  amp: number;
  singlePoint: boolean;
}

interface ActiveRunner {
  input: RunnerInput;
  img: HTMLImageElement;
  gifUrl: string;
  state: RunnerMotionState;
  rangeStart: number;
  rangeEnd: number;
}

const SPRITE_SIZE = 52;
const ANCHOR_Y_RATIO = 0.72;
const EDGE_FADE_WIDTH = 0.04;
const MAX_TILT_DEG = 25;

function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/** Multiplicador suave según salud del monitor (UP avanza firme; caídos/lentos ceden paso). */
export function statusPaceMultiplier(status: RunnerInput['status']): number {
  if (status === 'UP') return 1.0;
  if (status === 'DEGRADED' || status === 'PENDING') return 0.85;
  return 0.65;
}

/** Opacidad con fade-in/out en los bordes izquierdo y derecho del recorrido (`u ∈ [0, 1]`). */
export function computeEdgeOpacity(u: number): number {
  if (u < EDGE_FADE_WIDTH) return Math.max(0, u / EDGE_FADE_WIDTH);
  if (u > 1 - EDGE_FADE_WIDTH) return Math.max(0, (1 - u) / EDGE_FADE_WIDTH);
  return 1;
}

/** Interpola linealmente `y >= 0` sobre `points` ordenados por `ts` en O(log N). */
export function sampleCurveAt(points: readonly RunnerPoint[], ts: number): number | null {
  const len = points.length;
  if (len === 0) return null;
  if (len === 1 || ts <= points[0].ts) return Math.max(0, points[0].y);
  if (ts >= points[len - 1].ts) return Math.max(0, points[len - 1].y);

  let lo = 0;
  let hi = len - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (points[mid].ts <= ts) lo = mid;
    else hi = mid;
  }

  const p0 = points[lo];
  const p1 = points[hi];
  const span = p1.ts - p0.ts;
  const alpha = span > 0 ? (ts - p0.ts) / span : 0;
  return Math.max(0, p0.y + (p1.y - p0.y) * alpha);
}

/**
 * Capa de corredores temáticos animada fuera de Angular (`NgZone.runOutsideAngular`).
 * Desacopla los GIFs del último punto fijo de ECharts para que recorran sus curvas reales en
 * bucle suave y se adelanten entre sí sin re-renderizar ECharts ni disparar change detection.
 */
export class ChartRunnersOverlay {
  private chart: echarts.ECharts | null = null;
  private container: HTMLDivElement | null = null;
  private readonly runners = new Map<string, ActiveRunner>();
  private readonly motionCache = new Map<string, RunnerMotionState>();
  private readonly hiddenSeries = new Set<string>();

  private rafId: number | null = null;
  private lastFrameMs = 0;
  private elapsedSec = 0;
  private visibilityBound = false;

  private readonly onLegendSelectChanged = (event: unknown): void => {
    const selected = (event as { selected?: Record<string, boolean> })?.selected;
    if (!selected) return;
    this.hiddenSeries.clear();
    for (const [name, visible] of Object.entries(selected)) {
      if (visible === false) this.hiddenSeries.add(name);
    }
    this.renderFrame(0);
  };

  private readonly onVisibilityChange = (): void => {
    if (typeof document === 'undefined') return;
    if (document.hidden) {
      this.stopLoop();
    } else if (this.runners.size > 0 && !this.prefersReducedMotion()) {
      this.startLoop();
    }
  };

  /**
   * @param ignoreReducedMotion true en sesiones TV/Kiosko: una pantalla de sala no expresa la
   *   preferencia de accesibilidad de una persona, y esos equipos suelen tener las animaciones del
   *   sistema apagadas por rendimiento, lo que dejaría a los personajes quietos.
   */
  constructor(
    private readonly ngZone: NgZone,
    private readonly ignoreReducedMotion: () => boolean = () => false,
  ) {}

  attach(chart: echarts.ECharts, container: HTMLDivElement): void {
    if (this.chart === chart && this.container === container) return;
    this.detachChartListeners();
    this.chart = chart;
    this.container = container;
    this.hiddenSeries.clear();
    chart.on('legendselectchanged', this.onLegendSelectChanged);
    this.ensureVisibilityListener();
  }

  sync(inputs: readonly RunnerInput[], chartRangeStart: number, chartRangeEnd: number): void {
    if (!this.container || !this.chart || this.chart.isDisposed()) {
      this.clearRunners();
      return;
    }

    const validInputs = inputs.filter((r) => r.points.length > 0);
    if (validInputs.length === 0) {
      this.clearRunners();
      return;
    }

    const activeIds = new Set(validInputs.map((r) => r.id));
    for (const [id, existing] of this.runners.entries()) {
      if (!activeIds.has(id)) {
        existing.img.remove();
        this.runners.delete(id);
      }
    }

    const total = validInputs.length;
    validInputs.forEach((input, index) => {
      const firstTs = input.points[0].ts;
      const lastTs = input.points[input.points.length - 1].ts;
      const effectiveStart = Math.max(chartRangeStart, firstTs);
      const effectiveEnd = Math.min(chartRangeEnd, lastTs);
      const singlePoint = input.points.length < 2 || effectiveEnd <= effectiveStart;

      let state = this.motionCache.get(input.id);
      if (!state) {
        const h = hashString(input.id);
        // Reparto inicial espaciado a lo largo de la pista para que nunca arranquen amontonados.
        const initialU = total === 1 ? 0.18 : 0.06 + ((index + 0.5) / total) * 0.84;
        state = {
          u: initialU,
          baseSpeed: 0.032 + ((h % 1000) / 1000) * 0.022,
          freq: 0.45 + (((h >>> 10) % 1000) / 1000) * 0.45,
          phase: (((h >>> 20) % 1000) / 1000) * Math.PI * 2,
          amp: 0.28,
          singlePoint,
        };
        this.motionCache.set(input.id, state);
      } else {
        state.singlePoint = singlePoint;
      }

      const existing = this.runners.get(input.id);
      if (existing) {
        existing.input = input;
        existing.state = state;
        existing.rangeStart = effectiveStart;
        existing.rangeEnd = effectiveEnd;
        // Solo reasignar `src` si el GIF cambió para no reiniciar la animación del sprite.
        if (existing.gifUrl !== input.gifUrl) {
          existing.gifUrl = input.gifUrl;
          existing.img.src = input.gifUrl;
        }
      } else {
        const img = this.createSpriteElement(input.gifUrl);
        this.container!.appendChild(img);
        this.runners.set(input.id, {
          input,
          img,
          gifUrl: input.gifUrl,
          state,
          rangeStart: effectiveStart,
          rangeEnd: effectiveEnd,
        });
      }
    });

    this.renderFrame(0);
    if (this.prefersReducedMotion() || (typeof document !== 'undefined' && document.hidden)) {
      this.stopLoop();
    } else {
      this.startLoop();
    }
  }

  /** Re-proyecta posiciones tras un resize del gráfico sin avanzar el tiempo. */
  reposition(): void {
    if (this.runners.size > 0) {
      this.renderFrame(0);
    }
  }

  clearRunners(): void {
    this.stopLoop();
    for (const r of this.runners.values()) {
      r.img.remove();
    }
    this.runners.clear();
  }

  destroy(): void {
    this.clearRunners();
    this.detachChartListeners();
    this.removeVisibilityListener();
    this.motionCache.clear();
    this.hiddenSeries.clear();
    this.container = null;
  }

  private createSpriteElement(gifUrl: string): HTMLImageElement {
    const img = document.createElement('img');
    img.src = gifUrl;
    img.alt = '';
    img.draggable = false;
    img.decoding = 'async';
    img.style.position = 'absolute';
    img.style.left = '0';
    img.style.top = '0';
    img.style.width = `${SPRITE_SIZE}px`;
    img.style.height = `${SPRITE_SIZE}px`;
    img.style.pointerEvents = 'none';
    img.style.userSelect = 'none';
    img.style.willChange = 'transform, opacity';
    img.style.transformOrigin = `50% ${Math.round(ANCHOR_Y_RATIO * 100)}%`;
    img.style.opacity = '0';
    return img;
  }

  private startLoop(): void {
    if (this.rafId !== null) return;
    this.lastFrameMs = performance.now();
    this.ngZone.runOutsideAngular(() => {
      const tick = (now: number): void => {
        if (!this.chart || this.chart.isDisposed() || this.runners.size === 0) {
          this.rafId = null;
          return;
        }
        const dt = Math.min(0.1, Math.max(0, (now - this.lastFrameMs) / 1000));
        this.lastFrameMs = now;
        this.renderFrame(dt);
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    });
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private renderFrame(dt: number): void {
    if (!this.chart || this.chart.isDisposed()) return;
    if (this.chart.getWidth() <= 0 || this.chart.getHeight() <= 0) {
      for (const r of this.runners.values()) r.img.style.opacity = '0';
      return;
    }

    this.elapsedSec += dt;

    for (const r of this.runners.values()) {
      if (this.hiddenSeries.has(r.input.seriesName)) {
        r.img.style.opacity = '0';
        continue;
      }

      const { state, input } = r;
      let ts: number;
      let opacity = 1;

      if (state.singlePoint) {
        ts = input.points[0].ts;
      } else {
        if (dt > 0) {
          const wave = 1 + state.amp * Math.sin(this.elapsedSec * state.freq + state.phase);
          const speed = state.baseSpeed * wave * statusPaceMultiplier(input.status);
          state.u = (state.u + speed * dt) % 1;
        }
        ts = r.rangeStart + state.u * (r.rangeEnd - r.rangeStart);
        opacity = computeEdgeOpacity(state.u);
      }

      const y = sampleCurveAt(input.points, ts);
      if (y === null) {
        r.img.style.opacity = '0';
        continue;
      }

      let pxResult: number | number[];
      try {
        pxResult = this.chart.convertToPixel({ seriesIndex: 0 }, [ts, y]);
      } catch {
        r.img.style.opacity = '0';
        continue;
      }

      if (!Array.isArray(pxResult) || !Number.isFinite(pxResult[0]) || !Number.isFinite(pxResult[1])) {
        r.img.style.opacity = '0';
        continue;
      }

      const [px, py] = pxResult;
      let angle = 0;

      if (!state.singlePoint) {
        const dtSample = (r.rangeEnd - r.rangeStart) * 0.015;
        const tsPrev = Math.max(r.rangeStart, ts - dtSample);
        const tsNext = Math.min(r.rangeEnd, ts + dtSample);
        const yPrev = sampleCurveAt(input.points, tsPrev);
        const yNext = sampleCurveAt(input.points, tsNext);
        if (yPrev !== null && yNext !== null && tsNext > tsPrev) {
          try {
            const pPrev = this.chart.convertToPixel({ seriesIndex: 0 }, [tsPrev, yPrev]);
            const pNext = this.chart.convertToPixel({ seriesIndex: 0 }, [tsNext, yNext]);
            if (
              Array.isArray(pPrev) &&
              Array.isArray(pNext) &&
              Number.isFinite(pPrev[0]) &&
              Number.isFinite(pPrev[1]) &&
              Number.isFinite(pNext[0]) &&
              Number.isFinite(pNext[1])
            ) {
              const rawDeg = (Math.atan2(pNext[1] - pPrev[1], pNext[0] - pPrev[0]) * 180) / Math.PI;
              angle = Math.max(-MAX_TILT_DEG, Math.min(MAX_TILT_DEG, rawDeg));
            }
          } catch {
            angle = 0;
          }
        }
      }

      const tx = px - SPRITE_SIZE / 2;
      const ty = py - SPRITE_SIZE * ANCHOR_Y_RATIO;
      r.img.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) rotate(${angle.toFixed(1)}deg)`;
      r.img.style.opacity = opacity.toFixed(2);
    }
  }

  private prefersReducedMotion(): boolean {
    if (this.ignoreReducedMotion()) return false;
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  private ensureVisibilityListener(): void {
    if (this.visibilityBound || typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.visibilityBound = true;
  }

  private removeVisibilityListener(): void {
    if (!this.visibilityBound || typeof document === 'undefined') return;
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.visibilityBound = false;
  }

  private detachChartListeners(): void {
    if (this.chart && !this.chart.isDisposed()) {
      this.chart.off('legendselectchanged', this.onLegendSelectChanged);
    }
    this.chart = null;
  }
}
