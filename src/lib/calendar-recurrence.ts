// Recurrencia del calendario (DISENO-MEJORAS-13 §3.2) — reglas puras.
// El evento padre guarda la regla; aquí se decide qué fechas produce en un
// rango. Las ocurrencias concretas se persisten en CalendarOccurrence.

export type RecurrenceKind = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'interval';

export const RECURRENCE_KINDS: RecurrenceKind[] = ['none', 'daily', 'weekly', 'monthly', 'yearly', 'interval'];

export interface RecurrenceRule {
  date: Date;
  kind: RecurrenceKind;
  /** Sólo `interval`: cada N días. `weekly`: cada N semanas (1 por defecto). */
  interval?: number | null;
  /** 0 = domingo … 6 = sábado. Por defecto, el día de `date`. */
  weekday?: number | null;
  /** 1–31. Por defecto, el día del mes de `date`. */
  dayOfMonth?: number | null;
  /** Última fecha permitida (inclusive). null = sin fin. */
  until?: Date | null;
}

const DAY = 86_400_000;

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function validateRecurrence(rule: RecurrenceRule, now: Date = new Date()): string | null {
  if (!RECURRENCE_KINDS.includes(rule.kind)) return 'Tipo de recurrencia inválido';
  if (isNaN(rule.date.getTime())) return 'Fecha inválida';
  if (rule.kind === 'none') return null;

  if (rule.kind === 'interval') {
    if (!rule.interval || !Number.isInteger(rule.interval) || rule.interval < 1) {
      return 'El intervalo debe ser un número entero de días mayor o igual a 1';
    }
    if (rule.date.getTime() < now.getTime() - DAY) {
      return 'La fecha de inicio de la serie ya pasó';
    }
  }
  if (rule.kind === 'weekly') {
    const wd = rule.weekday ?? rule.date.getDay();
    if (!Number.isInteger(wd) || wd < 0 || wd > 6) return 'El día de la semana debe estar entre 0 y 6';
    if (rule.interval !== undefined && rule.interval !== null && (!Number.isInteger(rule.interval) || rule.interval < 1)) {
      return 'El intervalo de semanas debe ser mayor o igual a 1';
    }
  }
  if (rule.kind === 'monthly') {
    const dom = rule.dayOfMonth ?? rule.date.getDate();
    if (!Number.isInteger(dom) || dom < 1 || dom > 31) return 'El día del mes debe estar entre 1 y 31';
  }
  if (rule.until) {
    if (isNaN(rule.until.getTime())) return 'La fecha de fin de la serie es inválida';
    if (rule.until.getTime() < rule.date.getTime() - DAY) return 'La serie termina antes de empezar';
    if (rule.until.getTime() < now.getTime() - DAY) return 'La serie ya terminó (fecha de fin pasada)';
  }
  return null;
}

/**
 * Fechas de la serie dentro de [from, to] (inclusive), con la hora de `rule.date`.
 * Devuelve como máximo `max` ocurrencias y nunca más allá de `until`.
 */
export function generateOccurrences(rule: RecurrenceRule, from: Date, to: Date, max = 200): Date[] {
  if (rule.kind === 'none') return [];
  const out: Date[] = [];
  const base = startOfDay(rule.date);
  const hour = rule.date.getHours();
  const minute = rule.date.getMinutes();
  const hardEnd = rule.until ? Math.min(to.getTime(), rule.until.getTime()) : to.getTime();
  const startDay = startOfDay(from).getTime();
  if (hardEnd < startDay) return [];

  // Recorrer día por día desde la base; tope de 10 años por seguridad.
  const limitDay = Math.min(hardEnd, base.getTime() + 3660 * DAY);
  const weekday = rule.weekday ?? rule.date.getDay();
  const dayOfMonth = rule.dayOfMonth ?? rule.date.getDate();
  const interval = rule.interval ?? 1;

  for (let t = base.getTime(); t <= limitDay && out.length < max; t += DAY) {
    const d = new Date(t);
    let match = false;
    if (rule.kind === 'daily') match = Math.round((t - base.getTime()) / DAY) % interval === 0;
    else if (rule.kind === 'weekly') match = d.getDay() === weekday && Math.floor((t - base.getTime()) / (7 * DAY)) % interval === 0;
    else if (rule.kind === 'monthly') match = d.getDate() === dayOfMonth;
    else if (rule.kind === 'yearly') match = d.getMonth() === base.getMonth() && d.getDate() === base.getDate();
    else if (rule.kind === 'interval') match = Math.round((t - base.getTime()) / DAY) % interval === 0;

    if (!match) continue;
    const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour, minute, 0, 0);
    if (at.getTime() < startDay) continue;
    if (at.getTime() > hardEnd) break;
    out.push(at);
  }
  return out;
}
