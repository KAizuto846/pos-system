// Reglas puras de «stock dudoso» (DISENO-MEJORAS-13 §1.4) — sin Prisma, para
// poder probarlas y usarlas también en el navegador.
export interface StockSuspectInput {
  stock: number;
  /** Suma de deltas del libro; null si el producto nunca ha tenido movimientos. */
  movementSum: number | null;
  adjustCount30d: number;
  soldToday: boolean;
}

export function stockSuspectReasons(i: StockSuspectInput): string[] {
  const reasons: string[] = [];
  if (i.stock < 0) reasons.push(`Stock negativo (${i.stock})`);
  if (i.movementSum !== null && i.movementSum !== i.stock) {
    reasons.push(`El libro suma ${i.movementSum} y el stock dice ${i.stock}`);
  }
  if (i.stock <= 0 && !i.soldToday) reasons.push('Sin piezas y sin venta hoy');
  if (i.adjustCount30d > 3) reasons.push(`${i.adjustCount30d} ajustes manuales en 30 días`);
  return reasons;
}
