// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
/**
 * Cálculo de la programación de informes periódicos (AZ-045 / QA-001).
 *
 * Antes la hora configurada se comparaba contra `now.getHours()` — la hora LOCAL DEL PROCESO.
 * En Docker el proceso corre en UTC, así que un informe configurado a las 10:00 por un usuario en
 * UTC-5 llegaba a las 05:00 de su reloj. Ahora cada definición guarda su zona horaria IANA
 * (ej. "America/Lima") y la próxima ejecución se calcula como un instante absoluto (`nextRunAt`),
 * independiente de la zona del servidor.
 *
 * Módulo puro y sin dependencias (solo `Intl`), para poder testearlo aislado.
 */

export type ScheduleFrequency = "daily" | "weekly" | "monthly" | "interval";

export interface ReportSchedule {
  frequency: ScheduleFrequency;
  hour: number; // 0-23, en `timezone`
  minute: number; // 0-59, en `timezone`
  dayOfWeek?: number; // 0-6 (0 = domingo), solo weekly
  dayOfMonth?: number; // 1-31, solo monthly; si el mes es más corto se usa su último día
  intervalDays?: number; // >= 1, solo interval
  startDate?: string; // "YYYY-MM-DD" en `timezone`, ancla de interval (primer envío posible)
  timezone: string; // IANA, ej. "America/Lima"
}

const DAY_MS = 24 * 60 * 60 * 1000;

interface ZonedParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = formatterCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatterCache.set(timeZone, fmt);
  }
  return fmt;
}

/** true si `timeZone` es un identificador IANA que el runtime reconoce. */
export function isValidTimeZone(timeZone: unknown): timeZone is string {
  if (typeof timeZone !== "string" || timeZone.trim().length === 0) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** Componentes de fecha/hora de pared de `date` vistos en `timeZone`. */
export function getZonedParts(date: Date, timeZone: string): ZonedParts {
  const parts = getFormatter(timeZone).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour") % 24,
    minute: get("minute"),
    second: get("second"),
  };
}

/** Diferencia (ms) entre la hora de pared en `timeZone` y UTC para el instante `date`. */
function getOffsetMs(date: Date, timeZone: string): number {
  const p = getZonedParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - (date.getTime() - date.getUTCMilliseconds());
}

/**
 * Convierte una hora de pared (año/mes/día hh:mm en `timeZone`) al instante UTC correspondiente.
 * Si la hora no existe por un cambio de horario (DST), queda corrida al instante válido cercano.
 */
export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const offset1 = getOffsetMs(new Date(guess), timeZone);
  let ts = guess - offset1;
  const offset2 = getOffsetMs(new Date(ts), timeZone);
  if (offset2 !== offset1) ts = guess - offset2;
  return new Date(ts);
}

/** Número de día civil (días desde 1970-01-01) — aritmética de calendario sin zonas horarias. */
function civilDay(year: number, month: number, day: number): number {
  return Math.floor(Date.UTC(year, month - 1, day) / DAY_MS);
}

function fromCivilDay(dayNumber: number): { year: number; month: number; day: number } {
  const d = new Date(dayNumber * DAY_MS);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function parseStartDate(value: string | undefined): number | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  return civilDay(Number(match[1]), Number(match[2]), Number(match[3]));
}

/**
 * Próximo instante de envío ESTRICTAMENTE posterior a `after`, según `schedule`.
 * Lanza si la programación es inválida (zona horaria desconocida, campos fuera de rango).
 */
export function computeNextRunAt(schedule: ReportSchedule, after: Date): Date {
  const { frequency, hour, minute, timezone } = schedule;
  if (!isValidTimeZone(timezone)) throw new Error(`Zona horaria inválida: ${timezone}`);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) throw new Error(`Hora inválida: ${hour}`);
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) throw new Error(`Minuto inválido: ${minute}`);

  const local = getZonedParts(after, timezone);
  const today = civilDay(local.year, local.month, local.day);
  const at = (dayNumber: number): Date => {
    const d = fromCivilDay(dayNumber);
    return zonedTimeToUtc(d.year, d.month, d.day, hour, minute, timezone);
  };

  switch (frequency) {
    case "daily": {
      const candidate = at(today);
      return candidate.getTime() > after.getTime() ? candidate : at(today + 1);
    }
    case "weekly": {
      const dow = schedule.dayOfWeek;
      if (dow === undefined || !Number.isInteger(dow) || dow < 0 || dow > 6) {
        throw new Error("Los informes semanales requieren dayOfWeek (0-6)");
      }
      const todayDow = new Date(today * DAY_MS).getUTCDay();
      const first = today + ((dow - todayDow + 7) % 7);
      const candidate = at(first);
      return candidate.getTime() > after.getTime() ? candidate : at(first + 7);
    }
    case "monthly": {
      const dom = schedule.dayOfMonth;
      if (dom === undefined || !Number.isInteger(dom) || dom < 1 || dom > 31) {
        throw new Error("Los informes mensuales requieren dayOfMonth (1-31)");
      }
      for (let i = 0; i < 3; i++) {
        const monthIndex = local.month - 1 + i;
        const year = local.year + Math.floor(monthIndex / 12);
        const month = (monthIndex % 12) + 1;
        const day = Math.min(dom, daysInMonth(year, month));
        const candidate = zonedTimeToUtc(year, month, day, hour, minute, timezone);
        if (candidate.getTime() > after.getTime()) return candidate;
      }
      throw new Error("No se pudo calcular el próximo envío mensual");
    }
    case "interval": {
      const n = schedule.intervalDays;
      if (n === undefined || !Number.isInteger(n) || n < 1 || n > 365) {
        throw new Error("Los informes cada X días requieren intervalDays (1-365)");
      }
      const anchor = parseStartDate(schedule.startDate) ?? today;
      const k = today <= anchor ? 0 : Math.ceil((today - anchor) / n);
      const first = anchor + k * n;
      const candidate = at(first);
      return candidate.getTime() > after.getTime() ? candidate : at(first + n);
    }
    default:
      throw new Error(`Frecuencia desconocida: ${String(frequency)}`);
  }
}

/**
 * Inicio del periodo cubierto por un informe que termina en `to`: 1 día (daily), 7 días (weekly),
 * un mes calendario (monthly) o `intervalDays` días (interval).
 */
export function computeReportPeriodStart(
  schedule: Pick<ReportSchedule, "frequency" | "intervalDays">,
  to: Date,
): Date {
  switch (schedule.frequency) {
    case "daily":
      return new Date(to.getTime() - DAY_MS);
    case "weekly":
      return new Date(to.getTime() - 7 * DAY_MS);
    case "monthly": {
      const from = new Date(to.getTime());
      const targetMonth = from.getUTCMonth() - 1;
      from.setUTCDate(1);
      from.setUTCMonth(targetMonth);
      const lastDay = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 0)).getUTCDate();
      from.setUTCDate(Math.min(to.getUTCDate(), lastDay));
      return from;
    }
    case "interval":
      return new Date(to.getTime() - Math.max(1, schedule.intervalDays ?? 1) * DAY_MS);
    default:
      return new Date(to.getTime() - DAY_MS);
  }
}

/** Zona horaria por defecto para definiciones que no tienen una guardada (datos anteriores). */
export function resolveDefaultTimeZone(configured?: string): string {
  if (isValidTimeZone(configured)) return configured;
  const processTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return isValidTimeZone(processTz) ? processTz : "UTC";
}

/** Fecha de hoy ("YYYY-MM-DD") vista en `timeZone`. */
export function todayInTimeZone(timeZone: string, now: Date = new Date()): string {
  const p = getZonedParts(now, timeZone);
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Extrae la programación de cualquier objeto con la forma de una definición de informe. */
export function toReportSchedule(source: {
  frequency: ScheduleFrequency;
  hour: number;
  minute?: number;
  dayOfWeek?: number;
  dayOfMonth?: number;
  intervalDays?: number;
  startDate?: string;
  timezone: string;
}): ReportSchedule {
  return {
    frequency: source.frequency,
    hour: source.hour,
    minute: source.minute ?? 0,
    dayOfWeek: source.dayOfWeek,
    dayOfMonth: source.dayOfMonth,
    intervalDays: source.intervalDays,
    startDate: source.startDate,
    timezone: source.timezone,
  };
}
