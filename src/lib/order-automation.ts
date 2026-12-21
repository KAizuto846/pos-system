// Cantidades sugeridas para automatizaciones de pedidos (DISENO-MEJORAS-13 §4.4)
// — matemática simple y auditable, en un módulo puro con pruebas.
//
// ventaMediaDiaria = unidades netas (ventas − reembolsos) de la ventana (30 días
//   por defecto, o desde el último pedido si el hueco es mayor) / días medidos
// coberturaDeseada = leadTimeDias + safetyDias
// cantidad = ceil(ventaMediaDiaria × coberturaDeseada − stock − enCamino)
// con piso en (minStock − stock) y redondeo a caja si el producto se pide por caja.

/** Un día en milisegundos. */
export const DAY_MS = 86_400_000;

export interface AutomationConfig {
  leadDays?: number;
  safetyDays?: number;
  minMarginPct?: number;
  excludeNoSales?: boolean;
  departmentIds?: number[];
  productIds?: number[];
  action?: 'draft' | 'draft_email' | 'notify_only';
  /** Ventana de ventas para la media diaria (default 30 días). */
  windowDays?: number;
  /** Al arrancar, ejecuta los disparos vencidos mientras el equipo estaba apagado. */
  catchUpOnBoot?: boolean;
  /** Día de la semana (0=domingo … 6=sábado) para el disparador schedule. */
  dayOfWeek?: number;
  /** Hora local "HH:MM" para el disparador schedule. */
  time?: string;
}

export interface AutomationProduct {
  productId: number;
  name: string;
  stock: number;
  minStock: number;
  price: number;
  cost: number;
  avgDailySales: number;
  /** Piezas ya pedidas y no recibidas (pedidos pending). */
  onOrder: number;
  isBox?: boolean;
  unitsPerBox?: number | null;
  departmentId?: number | null;
  /** Días medidos para la media (ventana completa o hueco desde el último pedido). */
  windowDays?: number;
}

export interface PlannedLine {
  productId: number;
  name: string;
  /** Cantidad en piezas/unidades (base de la fórmula). */
  quantity: number;
  /** Cantidad tal como se escribe en el pedido: cajas si isBox, si no unidades. */
  orderQuantity: number;
  isBox: boolean;
  unitsPerBox: number | null;
  stock: number;
  minStock: number;
  avgDailySales: number;
  onOrder: number;
  explanation: string;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function suggestedQuantity(
  p: AutomationProduct,
  cfg: AutomationConfig
): { quantity: number; explanation: string } {
  const lead = cfg.leadDays ?? 7;
  const safety = cfg.safetyDays ?? 7;
  const coverage = lead + safety;
  const stock = Math.max(0, p.stock);
  const onOrder = Math.max(0, p.onOrder);
  const avg = Math.max(0, p.avgDailySales);
  const win = Math.max(1, Math.round(p.windowDays ?? cfg.windowDays ?? 30));

  let raw: number;
  let basis: string;
  if (avg > 0) {
    const target = avg * coverage;
    raw = Math.ceil(target - stock - onOrder);
    basis = `Vendido ${round1(avg)}/día (${win} ${win === 1 ? 'día' : 'días'}) · cobertura ${coverage} días (${lead}+${safety}) · stock ${stock} · en camino ${onOrder}`;
  } else {
    raw = Math.max(0, p.minStock - stock - onOrder);
    basis = `Sin ventas en ${win} ${win === 1 ? 'día' : 'días'} · stock ${stock} · mínimo ${p.minStock} · en camino ${onOrder}`;
  }

  // Piso: nunca menos de lo que falta para el mínimo (si ya hay ventas).
  if (avg > 0) {
    raw = Math.max(raw, Math.max(0, p.minStock - stock - onOrder));
  }

  if (raw <= 0) {
    return { quantity: 0, explanation: `${basis} → no hace falta pedir` };
  }

  let quantity = raw;
  const boxed = p.isBox === true && (p.unitsPerBox ?? 0) > 1;
  if (boxed) {
    const per = p.unitsPerBox as number;
    quantity = Math.ceil(raw / per) * per;
    return {
      quantity,
      explanation: `${basis} → pedir ${quantity} (${Math.ceil(raw / per)} caja${Math.ceil(raw / per) > 1 ? 's' : ''} de ${per})`,
    };
  }
  return { quantity, explanation: `${basis} → pedir ${quantity}` };
}

/** Aplica los filtros de la automatización y devuelve las líneas sugeridas. */
export function planOrder(products: AutomationProduct[], cfg: AutomationConfig): PlannedLine[] {
  const out: PlannedLine[] = [];
  for (const p of products) {
    if (cfg.departmentIds && cfg.departmentIds.length > 0) {
      if (p.departmentId == null || !cfg.departmentIds.includes(p.departmentId)) continue;
    }
    if (cfg.productIds && cfg.productIds.length > 0 && !cfg.productIds.includes(p.productId)) continue;
    if (cfg.excludeNoSales && p.avgDailySales <= 0) continue;
    if (cfg.minMarginPct != null) {
      const margin = p.price > 0 ? ((p.price - p.cost) / p.price) * 100 : 0;
      if (margin < cfg.minMarginPct) continue;
    }
    const s = suggestedQuantity(p, cfg);
    if (s.quantity <= 0) continue;
    const boxed = p.isBox === true && (p.unitsPerBox ?? 0) > 1;
    const per = boxed ? (p.unitsPerBox as number) : 1;
    out.push({
      productId: p.productId,
      name: p.name,
      quantity: s.quantity,
      orderQuantity: boxed ? Math.ceil(s.quantity / per) : s.quantity,
      isBox: boxed,
      unitsPerBox: p.isBox ? p.unitsPerBox ?? null : null,
      stock: p.stock,
      minStock: p.minStock,
      avgDailySales: p.avgDailySales,
      onOrder: p.onOrder,
      explanation: s.explanation,
    });
  }
  return out.sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name));
}

/**
 * Une líneas del mismo producto (varias automatizaciones el mismo día): suma
 * cantidades y conserva la explicación más larga. El pedido se crea por
 * proveedor, no por automatización (§4.6).
 */
export function mergeLines(groups: PlannedLine[][]): PlannedLine[] {
  const byProduct = new Map<number, PlannedLine>();
  for (const lines of groups) {
    for (const l of lines) {
      const prev = byProduct.get(l.productId);
      if (!prev) {
        byProduct.set(l.productId, { ...l });
      } else {
        byProduct.set(l.productId, {
          ...prev,
          quantity: prev.quantity + l.quantity,
          orderQuantity: prev.orderQuantity + l.orderQuantity,
          onOrder: prev.onOrder,
          explanation: `${prev.explanation}`,
        });
      }
    }
  }
  return Array.from(byProduct.values());
}

// ─────────────────────────────────────────────────────────────────────────
// Calendario del disparador "schedule" y continuidad de rangos de pedido
// ─────────────────────────────────────────────────────────────────────────

/** Clave de día local (YYYY-MM-DD) — sin `toISOString` para no cruzar zonas. */
export function localDayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Suma días a una clave YYYY-MM-DD usando aritmética UTC (sin desfase horario). */
export function shiftDayKey(key: string, delta: number): string {
  const [y, m, d] = key.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + delta));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

/** Diferencia en días entre dos claves (a − b). */
export function diffDayKeys(a: string, b: string): number {
  const [ay, am, ad] = a.slice(0, 10).split('-').map(Number);
  const [by, bm, bd] = b.slice(0, 10).split('-').map(Number);
  const utcA = Date.UTC(ay, (am || 1) - 1, ad || 1);
  const utcB = Date.UTC(by, (bm || 1) - 1, bd || 1);
  return Math.round((utcA - utcB) / DAY_MS);
}

export interface ScheduleSpec {
  dayOfWeek?: number;
  time?: string;
  offsetDays?: number;
}

function parseTime(spec: ScheduleSpec): { hh: number; mm: number } | null {
  const m = (spec.time || "08:00").match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh > 23 || mm > 59) return null;
  return { hh, mm };
}

/**
 * Última ocurrencia programada que ya llegó (<= now). Es la base del catch-up:
 * si el equipo estaba apagado a la hora del disparo, la ocurrencia sigue
 * siendo la de ese día y se ejecuta al arrancar si lastRunAt es anterior.
 */
export function lastScheduledOccurrence(spec: ScheduleSpec, now: Date): Date | null {
  const t = parseTime(spec);
  if (!t) return null;
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate(), t.hh, t.mm, 0, 0);
  if (base.getTime() > now.getTime()) base.setDate(base.getDate() - 1);
  const hasDow = spec.dayOfWeek != null && spec.dayOfWeek >= 0 && spec.dayOfWeek <= 6;
  if (hasDow) {
    const back = (base.getDay() - (spec.dayOfWeek as number) + 7) % 7;
    base.setDate(base.getDate() - back);
  }
  return base;
}

/**
 * Próximo instante de un disparador `schedule` a partir de `from`.
 * dayOfWeek 0=domingo … 6=sábado; time "HH:MM". Si no hay día, es diario a esa hora.
 * Si `from` cae exactamente en la hora programada, devuelve ESE instante (el loop
 * decide si ya corrió con runKey). Si la hora ya pasó, salta a la siguiente
 * semana (o al día siguiente si no hay día).
 */
export function nextScheduledRun(spec: ScheduleSpec, from: Date): Date | null {
  const time = (spec.time || '08:00').match(/^(\d{1,2}):(\d{2})/);
  if (!time) return null;
  const hh = Number(time[1]);
  const mm = Number(time[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh > 23 || mm > 59) return null;

  const hasDow = spec.dayOfWeek != null && spec.dayOfWeek >= 0 && spec.dayOfWeek <= 6;
  const candidate = new Date(from.getFullYear(), from.getMonth(), from.getDate(), hh, mm, 0, 0);

  if (hasDow) {
    let delta = (spec.dayOfWeek as number) - candidate.getDay();
    if (delta < 0) delta += 7;
    candidate.setDate(candidate.getDate() + delta);
    // mismo día pero hora ya pasada → siguiente semana
    if (delta === 0 && candidate.getTime() < from.getTime()) {
      candidate.setDate(candidate.getDate() + 7);
    }
    return candidate;
  }

  // diario: si la hora ya pasó, mañana
  if (candidate.getTime() < from.getTime()) {
    candidate.setDate(candidate.getDate() + 1);
  }
  return candidate;
}

/** ¿Toca ejecutar por calendario en `now`? (ventana de 15 min del loop de 10 min). */
export function isScheduleDue(spec: ScheduleSpec, now: Date, lastRunKey?: string | null): boolean {
  const time = (spec.time || '08:00').match(/^(\d{1,2}):(\d{2})/);
  if (!time) return false;
  const hh = Number(time[1]);
  const mm = Number(time[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh > 23 || mm > 59) return false;
  const todayKey = localDayKey(now);
  const scheduledToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0, 0);
  const hasDow = spec.dayOfWeek != null && spec.dayOfWeek >= 0 && spec.dayOfWeek <= 6;
  if (hasDow && scheduledToday.getDay() !== spec.dayOfWeek) return false;
  if (now.getTime() < scheduledToday.getTime()) return false;
  if (lastRunKey && lastRunKey.endsWith(`:${todayKey}`)) return false;
  return true;
}

// ─────────────────────────────────────────────────────────────────────────
// Continuidad: el hueco entre el último pedido y hoy no se pierde
// ─────────────────────────────────────────────────────────────────────────

export interface RangeContinuity {
  /** Fecha desde la que se miran las ventas (clave YYYY-MM-DD local). */
  dateFrom: string;
  /** Días medidos con esa ventana. */
  windowDays: number;
  /** true = la ventana se extendió más allá de windowDays porque el último pedido es viejo. */
  extended: boolean;
  /** Días transcurridos desde el último pedido (0 si no hay último pedido). */
  daysSinceLast: number;
  /** Instante exacto (ISO) donde terminó el último pedido, si se conoce. */
  lastOrderToISO: string | null;
  /** Nota para mostrar en la UI. */
  note: string;
}

/**
 * Calcula la ventana de ventas para el próximo pedido de un proveedor.
 *
 * Regla de oro: NUNCA se pierden días. Si el último pedido fue hace más de
 * `windowDays` días (o no hay último pedido), la ventana empieza el día del
 * último pedido (o, sin él, `windowDays` atrás). Así el pedido de hoy incluye
 * las ventas de todos los días transcurridos, no solo las de "los últimos 30".
 */
export function computeRangeContinuity(
  now: Date,
  lastOrderToISO: string | null | undefined,
  windowDays = 30
): RangeContinuity {
  const win = Math.max(1, Math.round(windowDays));
  const todayKey = localDayKey(now);
  // Hoy cuenta como día 1: una ventana de 30 días empieza hace 29 días.
  const defaultFrom = shiftDayKey(todayKey, -(win - 1));

  if (!lastOrderToISO) {
    return {
      dateFrom: defaultFrom,
      windowDays: win,
      extended: false,
      daysSinceLast: 0,
      lastOrderToISO: null,
      note: `Sin pedido previo: se miran las ventas de los últimos ${win} días.`,
    };
  }

  const last = new Date(lastOrderToISO);
  if (Number.isNaN(last.getTime())) {
    return {
      dateFrom: defaultFrom,
      windowDays: win,
      extended: false,
      daysSinceLast: 0,
      lastOrderToISO: null,
      note: `Sin pedido previo: se miran las ventas de los últimos ${win} días.`,
    };
  }

  // El último pedido "cortó" las ventas hasta este día: se empieza UN día
  // después para no contar dos veces lo ya pedido. Si el último pedido fue
  // hoy, el hueco es 0 y se toma la ventana completa.
  const lastDayKey = localDayKey(last);
  const daysSinceLast = Math.max(0, diffDayKeys(todayKey, lastDayKey));
  const fromKey = shiftDayKey(todayKey, -(win - 1));
  const extended = daysSinceLast > win;
  const dateFrom = extended ? shiftDayKey(lastDayKey, 1) : fromKey;
  const measured = Math.max(1, diffDayKeys(todayKey, dateFrom) + 1);

  return {
    dateFrom,
    windowDays: measured,
    extended,
    daysSinceLast,
    lastOrderToISO: last.toISOString(),
    note: extended
      ? `El último pedido terminó el ${last.toLocaleString('es-MX')} (hace ${daysSinceLast} días). La ventana se extendió a ${measured} días para no perder días.`
      : `El último pedido terminó el ${last.toLocaleString('es-MX')} (hace ${daysSinceLast} días). Ventana: ${measured} días.`,
  };
}
