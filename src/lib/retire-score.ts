// Score de candidato a retiro (DISENO-MEJORAS-13 §1.3) — función PURA.
//
// Explicable a propósito: separa abandono, poca venta, stock atorado,
// tendencia y margen flojo para poder decirle al dueño POR QUÉ la sugiere
// («$4 200 parados en 18 piezas, sin venta hace 210 días, margen 6 %»).
export interface RetireScoreInput {
  daysSinceLastSale: number;
  unitsSold: number;
  stock: number;
  unitMargin: number;
  price: number;
  daysWindow: number;
  recent30: number;
  prior30: number;
  penalties: number;
}

export type RetireVerdict = 'retire' | 'review' | 'keep';

export interface RetireScoreResult {
  score: number;
  verdict: RetireVerdict;
  coverageDays: number | null;
  traction: number;
  parts: {
    abandonment: number;
    lowSales: number;
    stuckStock: number;
    declining: number;
    thinMargin: number;
  };
}

const D = 90; // días de abandono que satura el componente

export function scoreRetirement(input: RetireScoreInput): RetireScoreResult {
  const { daysSinceLastSale, unitsSold, stock, unitMargin, price, daysWindow, recent30, prior30 } = input;

  const abandonment = Math.min(1, Math.max(0, daysSinceLastSale / D));
  const expected = Math.max(1, daysWindow / 30); // ventas "normales" de la ventana: 1 al mes
  const lowSales = 1 - Math.min(1, unitsSold / expected);
  const cap = Math.max(10, stock + unitsSold);
  const stuckStock = Math.min(1, Math.max(0, stock / cap));
  const traction = prior30 > 0 ? Math.min(1, recent30 / prior30) : recent30 > 0 ? 1 : 0;
  const declining = 1 - Math.min(1, traction);
  const marginRatio = price > 0 ? Math.max(0, unitMargin / price) : 0;
  // margen > 40 % ya no penaliza; se escala para que 0 % margen sea 1
  const thinMargin = 1 - Math.min(1, marginRatio / 0.4);

  const raw =
    100 *
    (0.3 * abandonment +
      0.2 * lowSales +
      0.25 * stuckStock +
      0.15 * declining +
      0.1 * thinMargin);

  const score = Math.max(0, Math.min(100, Math.round(raw + (input.penalties || 0))));

  const avgDaily = unitsSold > 0 ? unitsSold / daysWindow : 0;
  const coverageDays = avgDaily > 0 ? Math.round(stock / avgDaily) : null;

  return {
    score,
    verdict: score >= 70 ? 'retire' : score >= 40 ? 'review' : 'keep',
    coverageDays,
    traction,
    parts: { abandonment, lowSales, stuckStock, declining, thinMargin },
  };
}
