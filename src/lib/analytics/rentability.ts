// Rentabilidad (DISENO-MEJORAS-13 §12) — matemáticas puras y testeables.
// Regla de la casa: si un denominador es 0 el resultado es null (se muestra
// «—»), nunca Infinity ni NaN.

export interface PeriodTotals {
  /** Total cobrado en el periodo (con impuestos). */
  revenue: number;
  /** Reembolsos del periodo (monto devuelto). */
  refunds: number;
  /** Costo de lo vendido (Σ unitCost × cantidad). */
  cogs: number;
}

export function grossMargin(t: PeriodTotals): { netRevenue: number; grossMargin: number; marginPct: number | null } {
  const netRevenue = t.revenue - t.refunds;
  const grossMargin = netRevenue - t.cogs;
  const marginPct = netRevenue > 0 ? (grossMargin / netRevenue) * 100 : null;
  return { netRevenue, grossMargin, marginPct };
}

export function breakEven(
  fixedCostsMonthly: number,
  variableRatio: number
): { amount: number | null; contributionRatio: number } {
  const contributionRatio = 1 - variableRatio;
  if (contributionRatio <= 0) return { amount: null, contributionRatio };
  return { amount: fixedCostsMonthly / contributionRatio, contributionRatio };
}

/** Días que durará el stock al ritmo de ventas de la ventana (null si no se vende). */
export function coverageDays(stock: number, soldInWindow: number, windowDays = 30): number | null {
  if (soldInWindow <= 0) return null;
  const perDay = soldInWindow / windowDays;
  return Math.round((stock / perDay) * 10) / 10;
}

export function rotation(soldInWindow: number, averageStock: number, windowDays = 30): number | null {
  if (averageStock <= 0) return null;
  return Math.round(((soldInWindow / averageStock) * (30 / windowDays)) * 100) / 100;
}

export interface HeatCell {
  day: number; // 0 = domingo … 6 = sábado
  hour: number; // 0..23
  count: number;
}

/** Matriz día × hora de ventas (cuenta de tickets). Suma exactamente las fechas dadas. */
export function hourHeatmap(dates: Date[]): { cells: HeatCell[]; dayTotals: number[]; hourTotals: number[]; max: number } {
  const grid: number[][] = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  for (const d of dates) {
    const day = d.getDay();
    const hour = d.getHours();
    grid[day][hour] += 1;
  }
  const cells: HeatCell[] = [];
  const dayTotals = new Array<number>(7).fill(0);
  const hourTotals = new Array<number>(24).fill(0);
  let max = 0;
  for (let day = 0; day < 7; day++) {
    for (let hour = 0; hour < 24; hour++) {
      const count = grid[day][hour];
      dayTotals[day] += count;
      hourTotals[hour] += count;
      if (count > max) max = count;
      cells.push({ day, hour, count });
    }
  }
  return { cells, dayTotals, hourTotals, max };
}

/**
 * Afinidad por co-ocurrencia en tickets. soporte = tickets con A y B / tickets
 * con A; lift = soporte / frecuencia de B. Sin co-ocurrencias devuelve null
 * (no se inventa afinidad).
 */
export function affinity(
  ticketsWithA: number,
  ticketsWithB: number,
  ticketsWithBoth: number,
  totalTickets: number
): { support: number; lift: number } | null {
  if (ticketsWithA <= 0 || ticketsWithB <= 0 || totalTickets <= 0 || ticketsWithBoth <= 0) return null;
  const support = ticketsWithBoth / ticketsWithA;
  const freqB = ticketsWithB / totalTickets;
  if (freqB <= 0) return null;
  return { support: Math.round(support * 1000) / 1000, lift: Math.round((support / freqB) * 100) / 100 };
}

/** LTV aproximado: ticket medio × compras al año × vida esperada (r/(1−r)). */
export function ltv(ticketAvg: number, purchasesPerYear: number, retention: number): number | null {
  if (ticketAvg <= 0 || purchasesPerYear <= 0) return null;
  if (retention <= 0 || retention >= 1) return null;
  const lifetimeYears = retention / (1 - retention);
  return Math.round(ticketAvg * purchasesPerYear * lifetimeYears);
}

/**
 * Simulador de precio (supuesto explícito): si el precio sube δ% y la
 * elasticidad es e, las unidades cambian (1 + e·δ). e = 0 → no cambia la
 * demanda; e < 0 → subir precio baja unidades.
 */
export function priceSimulation(input: {
  price: number;
  cost: number;
  units: number;
  deltaPct: number;
  elasticity: number;
}): { newPrice: number; newUnits: number; revenue: number; margin: number; marginDelta: number } {
  const delta = input.deltaPct / 100;
  const newPrice = Math.round(input.price * (1 + delta) * 100) / 100;
  const newUnits = Math.max(0, Math.round(input.units * (1 + input.elasticity * delta)));
  const revenue = Math.round(newPrice * newUnits * 100) / 100;
  const margin = Math.round((newPrice - input.cost) * newUnits * 100) / 100;
  const currentMargin = (input.price - input.cost) * input.units;
  return {
    newPrice,
    newUnits,
    revenue,
    margin,
    marginDelta: Math.round((margin - currentMargin) * 100) / 100,
  };
}
