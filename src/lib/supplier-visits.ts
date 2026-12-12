// Cálculo de las visitas de proveedores para el calendario.
//
// La recurrencia base vive en Supplier (frequencyType/frequencyDays/
// frequencyDates/frequencyAnchorDate) y NUNCA se modifica al ajustar una
// visita: los adelantos, atrasos y cancelaciones se guardan como
// SupplierVisitOverride, una excepción por ocurrencia concreta.
//
// Todo se maneja con claves "YYYY-MM-DD" y aritmética en UTC para que el
// cambio de horario no desplace un día.

export type VisitKind = 'base' | 'moved' | 'cancelled' | 'extra' | 'moved-out';

export interface SupplierFrequencyInput {
  id: number;
  name: string;
  frequencyType: string;
  frequencyDays: number | null;
  frequencyDates: string | null;
  frequencyNote: string | null;
  frequencyAnchorDate: string | null;
}

export interface VisitOverrideInput {
  id: number;
  supplierId: number;
  originalDate: string;
  newDate: string | null;
  kind: string;
  note: string;
}

export interface VisitOccurrence {
  /** Clave estable para React y para identificar la visita en la UI. */
  key: string;
  supplierId: number;
  supplierName: string;
  /** Día en el que se presenta (o se presentaría) la visita. */
  date: string;
  /** Día que le tocaba según la frecuencia base. */
  originalDate: string;
  kind: VisitKind;
  overrideId: number | null;
  note: string;
  /** Solo en kind='moved-out': a dónde se movió. */
  movedTo?: string | null;
}

const DAY_MS = 86400000;
/** Ancla histórica: la frecuencia "cada X días" sin fecha de inicio se
 *  calculaba desde aquí. Se conserva para no mover las visitas ya vistas. */
export const LEGACY_ANCHOR = '2026-01-01';

export function dateKeyOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Convierte "YYYY-MM-DD" a Date a mediodía UTC (sin saltos de zona). */
export function toAnchorDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const key = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const parsed = new Date(`${key}T12:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Convierte "YYYY-MM-DD" (o ISO) a número de día desde 1970 en UTC. */
export function dayNumber(value: string): number {
  const key = value.slice(0, 10);
  const [y, m, d] = key.split('-').map(Number);
  if (!y || !m || !d) return NaN;
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}

export function keyFromDayNumber(day: number): string {
  const d = new Date(day * DAY_MS);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

export function addDaysKey(key: string, delta: number): string {
  return keyFromDayNumber(dayNumber(key) + delta);
}

/** Días del mes en formato "1,15" válidos para el mes de `key`. */
function fixedMonthDays(dates: string | null, monthKey: string): number[] {
  if (!dates) return [];
  const [, month, day] = monthKey.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(2000, month, 0)).getUTCDate();
  void day;
  return dates
    .split(',')
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => Number.isFinite(n) && n >= 1 && n <= daysInMonth);
}

/** Ocurrencias de la frecuencia base dentro del rango (sin excepciones). */
export function baseOccurrences(
  sup: SupplierFrequencyInput,
  fromKey: string,
  toKey: string,
): { date: string; note: string }[] {
  const out: { date: string; note: string }[] = [];
  const from = dayNumber(fromKey);
  const to = dayNumber(toKey);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return out;

  if (sup.frequencyType === 'days' && sup.frequencyDays && sup.frequencyDays > 0) {
    const step = Math.max(1, Math.floor(sup.frequencyDays));
    const anchored = !!sup.frequencyAnchorDate;
    const anchor = anchored
      ? dayNumber(sup.frequencyAnchorDate as string)
      : dayNumber(LEGACY_ANCHOR);
    if (!Number.isFinite(anchor)) return out;

    // Con fecha de inicio, la frecuencia NO se proyecta hacia atrás:
    // antes del ancla el proveedor simplemente no pasaba.
    let start = from;
    if (anchored && start < anchor) start = anchor;
    const k = Math.ceil((start - anchor) / step);
    for (let day = anchor + k * step; day <= to; day += step) {
      out.push({ date: keyFromDayNumber(day), note: sup.frequencyNote || '' });
    }
    return out;
  }

  if (sup.frequencyType === 'dates') {
    // Recorre mes por mes el rango pedido.
    const [fy, fm] = fromKey.split('-').map(Number);
    const [ty, tm] = toKey.split('-').map(Number);
    let y = fy;
    let m = fm;
    while (y < ty || (y === ty && m <= tm)) {
      const monthKey = `${y}-${String(m).padStart(2, '0')}-01`;
      for (const day of fixedMonthDays(sup.frequencyDates, monthKey)) {
        const key = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const n = dayNumber(key);
        if (n >= from && n <= to) out.push({ date: key, note: sup.frequencyNote || '' });
      }
      m += 1;
      if (m > 12) { m = 1; y += 1; }
    }
  }
  return out;
}

/**
 * Aplica las excepciones a las ocurrencias base y devuelve lo que se pinta:
 * - moved      → desaparece del día original y aparece en el nuevo
 * - cancelled  → se queda en el día original, marcada como cancelada
 * - extra      → aparece en su fecha, sin ocurrencia base
 * - moved-out  → la visita se fue fuera del rango visible: se deja una
 *                huella en el día original para no perder el rastro
 */
export function applyOverrides(
  sup: SupplierFrequencyInput,
  base: { date: string; note: string }[],
  overrides: VisitOverrideInput[],
  fromKey: string,
  toKey: string,
): VisitOccurrence[] {
  const out: VisitOccurrence[] = [];
  const from = dayNumber(fromKey);
  const to = dayNumber(toKey);
  const byOriginal = new Map<string, VisitOverrideInput>();
  for (const o of overrides) {
    if (o.supplierId !== sup.id) continue;
    byOriginal.set(o.originalDate.slice(0, 10), o);
  }
  const used = new Set<string>();

  for (const occ of base) {
    const ov = byOriginal.get(occ.date);
    if (ov) {
      used.add(ov.originalDate.slice(0, 10));
      if (ov.kind === 'cancelled') {
        out.push({
          key: `s${sup.id}-c-${occ.date}`,
          supplierId: sup.id,
          supplierName: sup.name,
          date: occ.date,
          originalDate: occ.date,
          kind: 'cancelled',
          overrideId: ov.id,
          note: ov.note || '',
        });
        continue;
      }
      const target = (ov.newDate || occ.date).slice(0, 10);
      const tn = dayNumber(target);
      if (tn >= from && tn <= to) {
        out.push({
          key: `s${sup.id}-m-${occ.date}-${target}`,
          supplierId: sup.id,
          supplierName: sup.name,
          date: target,
          originalDate: occ.date,
          kind: 'moved',
          overrideId: ov.id,
          note: ov.note || '',
        });
      } else {
        out.push({
          key: `s${sup.id}-o-${occ.date}`,
          supplierId: sup.id,
          supplierName: sup.name,
          date: occ.date,
          originalDate: occ.date,
          kind: 'moved-out',
          overrideId: ov.id,
          note: ov.note || '',
          movedTo: target,
        });
      }
      continue;
    }
    out.push({
      key: `s${sup.id}-b-${occ.date}`,
      supplierId: sup.id,
      supplierName: sup.name,
      date: occ.date,
      originalDate: occ.date,
      kind: 'base',
      overrideId: null,
      note: occ.note,
    });
  }

  // Excepciones que no corresponden a una ocurrencia base del rango.
  for (const ov of overrides) {
    if (ov.supplierId !== sup.id) continue;
    const orig = ov.originalDate.slice(0, 10);
    if (used.has(orig)) continue;
    if (ov.kind === 'extra') {
      const d = (ov.newDate || orig).slice(0, 10);
      const n = dayNumber(d);
      if (n >= from && n <= to) {
        out.push({
          key: `s${sup.id}-e-${d}-${ov.id}`,
          supplierId: sup.id,
          supplierName: sup.name,
          date: d,
          originalDate: orig,
          kind: 'extra',
          overrideId: ov.id,
          note: ov.note || '',
        });
      }
    } else if (ov.kind === 'cancelled') {
      // Cancelación de un día que no cae en la frecuencia visible (p. ej.
      // cancelado desde otro mes): se muestra igual para poder restaurarlo.
      const n = dayNumber(orig);
      if (n >= from && n <= to) {
        out.push({
          key: `s${sup.id}-c-${orig}-${ov.id}`,
          supplierId: sup.id,
          supplierName: sup.name,
          date: orig,
          originalDate: orig,
          kind: 'cancelled',
          overrideId: ov.id,
          note: ov.note || '',
        });
      }
    } else if (ov.kind === 'moved') {
      const d = (ov.newDate || orig).slice(0, 10);
      const n = dayNumber(d);
      if (n >= from && n <= to) {
        out.push({
          key: `s${sup.id}-mo-${orig}-${ov.id}`,
          supplierId: sup.id,
          supplierName: sup.name,
          date: d,
          originalDate: orig,
          kind: 'moved',
          overrideId: ov.id,
          note: ov.note || '',
        });
      }
    }
  }

  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Próximas N visitas desde hoy (para la vista previa del formulario). */
export function upcomingVisits(sup: SupplierFrequencyInput, count = 5, fromKey?: string): string[] {
  const start = fromKey || dateKeyOf(new Date());
  const end = addDaysKey(start, 400);
  const base = baseOccurrences(sup, start, end);
  return base.slice(0, count).map((b) => b.date);
}
