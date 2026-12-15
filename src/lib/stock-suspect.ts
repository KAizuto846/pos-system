// Stock dudoso (DISENO-MEJORAS-13 §1.4) — señal visible de descuadre.
//
// No se confía en una sola señal: un descuadre es «dudoso» cuando el libro de
// movimientos no cuadra con la caché, cuando el stock está en negativo, cuando
// no hay piezas y tampoco hubo venta en el día, o cuando se ajusta a mano una y
// otra vez (> 3 ajustes en 30 días). El objetivo es que el dueño lo VEA, no
// adivinar por qué un producto aparece en 0.
import { prisma } from '@/lib/prisma';
import { stockSuspectReasons, type StockSuspectInput } from '@/lib/stock-suspect-rules';

export { stockSuspectReasons };
export type { StockSuspectInput };

export interface StockSuspectRow {
  productId: number;
  name: string;
  barcode: string;
  stock: number;
  minStock: number;
  price: number;
  cost: number;
  movementSum: number | null;
  adjustCount30d: number;
  reasons: string[];
  /** Crítico = libro descuadrado o stock negativo (no solo «en cero»). */
  critical: boolean;
}

export async function getStockSuspects(): Promise<StockSuspectRow[]> {
  const since30 = new Date(Date.now() - 30 * 86_400_000);
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const products = await prisma.product.findMany({
    where: { active: true },
    select: { id: true, name: true, barcode: true, stock: true, minStock: true, price: true, cost: true },
  });
  if (products.length === 0) return [];

  const [movTotals, adjusts, soldToday] = await Promise.all([
    prisma.stockMovement.groupBy({ by: ['productId'], _sum: { delta: true } }),
    prisma.stockMovement.groupBy({
      by: ['productId'],
      where: { OR: [{ refType: 'adjust' }, { reason: 'adjust' }], createdAt: { gte: since30 } },
      _count: { _all: true },
    }),
    prisma.saleItem.groupBy({
      by: ['productId'],
      where: { sale: { createdAt: { gte: startOfDay } } },
      _sum: { quantity: true },
    }),
  ]);

  const sumByProduct = new Map<number, number>();
  for (const row of movTotals) {
    if (row._sum.delta !== null && row._sum.delta !== undefined) sumByProduct.set(row.productId, row._sum.delta);
  }
  const adjustByProduct = new Map<number, number>();
  for (const row of adjusts) adjustByProduct.set(row.productId, row._count._all);
  const soldTodaySet = new Set(soldToday.filter((r) => (r._sum.quantity ?? 0) > 0).map((r) => r.productId));

  const result: StockSuspectRow[] = [];
  for (const p of products) {
    const movementSum = sumByProduct.has(p.id) ? (sumByProduct.get(p.id) as number) : null;
    const reasons = stockSuspectReasons({
      stock: p.stock,
      movementSum,
      adjustCount30d: adjustByProduct.get(p.id) ?? 0,
      soldToday: soldTodaySet.has(p.id),
    });
    if (reasons.length === 0) continue;
    const critical =
      p.stock < 0 || (movementSum !== null && movementSum !== p.stock) || (adjustByProduct.get(p.id) ?? 0) > 3;
    result.push({
      productId: p.id,
      name: p.name,
      barcode: p.barcode,
      stock: p.stock,
      minStock: p.minStock,
      price: p.price,
      cost: p.cost,
      movementSum,
      adjustCount30d: adjustByProduct.get(p.id) ?? 0,
      reasons,
      critical,
    });
  }

  result.sort((a, b) => Number(b.critical) - Number(a.critical) || a.stock - b.stock);
  return result.slice(0, 200);
}
