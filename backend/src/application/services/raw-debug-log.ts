// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { maskHeaderValues } from "./monitor-secrets";

const MAX_LOG_LINES = 250;
const MAX_LINE_CHARS = 1024;

/**
 * Recopilador cronológico de eventos en bruto ("verbose", estilo `curl -v`) durante un chequeo
 * en modo debug o "Probar ahora". Cada línea lleva el tiempo relativo desde el inicio del chequeo.
 * Pensado para no crecer sin límite en respuestas anómalas (tope de líneas y longitud por línea).
 */
export class RawDebugLogger {
  private readonly lines: string[] = [];
  private truncated = false;

  constructor(private readonly startedAt = performance.now()) {}

  log(message: string): void {
    if (this.lines.length >= MAX_LOG_LINES) {
      if (!this.truncated) {
        this.truncated = true;
        this.lines.push(`[+${this.elapsedLabel()}] * (log recortado al alcanzar ${MAX_LOG_LINES} líneas)`);
      }
      return;
    }
    const clean = message.replace(/\r?\n/g, " ↵ ");
    const clipped = clean.length > MAX_LINE_CHARS ? `${clean.slice(0, MAX_LINE_CHARS)}…` : clean;
    this.lines.push(`[+${this.elapsedLabel()}] ${clipped}`);
  }

  logHeaders(prefix: ">" | "<", headers: Record<string, string>): void {
    const masked = maskHeaderValues(headers);
    for (const [name, value] of Object.entries(masked)) {
      this.log(`${prefix} ${name}: ${value}`);
    }
  }

  entries(): string[] {
    return this.lines;
  }

  private elapsedLabel(): string {
    return (performance.now() - this.startedAt).toFixed(1);
  }
}

/**
 * Añade líneas al `detail.rawLog` existente (si lo hay) sin pisar las generadas por el checker.
 */
export function appendRawLogEntries(
  detail: Record<string, unknown> | null | undefined,
  startedAt: number,
  messages: string[],
): void {
  if (!detail) return;
  const existing = Array.isArray(detail.rawLog) ? (detail.rawLog as string[]) : [];
  const elapsed = (performance.now() - startedAt).toFixed(1);
  for (const msg of messages) {
    if (existing.length >= MAX_LOG_LINES + 10) break;
    const clean = msg.replace(/\r?\n/g, " ↵ ");
    existing.push(`[+${elapsed} ms] ${clean.length > MAX_LINE_CHARS ? `${clean.slice(0, MAX_LINE_CHARS)}…` : clean}`);
  }
  detail.rawLog = existing;
}
