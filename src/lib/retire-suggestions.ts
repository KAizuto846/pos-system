// Sugerencias de retiro (DISENO-MEJORAS-13 §1.3) — capa de datos.
//
// Solo sugiere: no retira nada. La UI presenta «retirar / ignorar / revisar».
import { prisma } from '@/lib/prisma';
import { scoreRetirement, type RetireScoreResult, type RetireVerdict } from '@/lib/retire-score';

export interface RetireSuggestion {
  productId: number;
  name: string;
  barcode: string;
  departmentId: number | null;
  price: number;
  cost: number;
  stock: number;
  minStock: number;
  unitsSold: number;
  daysSinceLastSale: number;
  stockValue: number;
  marginPct: number;
  verdict: RetireVerdict;
  score: number;
  penalties: Array<{ reason: string; points: number }>;
  reason: string;
  calculation: RetireScoreResult;
}

function daysBetween(a: Date, b: Date): number {
  return Math.max(0, Math.floor((a.getTime() - b.getTime()) / 86_400_000));
}

export async function getRetireSuggestions(windowDays = 180): Promise<{ windowDays: number; suggestions: RetireSuggestion[] }> {
  const days = Math.max(30, Math.min(730, Math.floor(windowDays || 180)));
  const now = new Date();
  const since = new Date(now.getTime() - days * 86_400_000);
  const since30 = new Date(now.getTime() - 30 * 86_400_000);
  const sincePrior = new Date(now.getTime() - 60 * 86_400_000);

  const products = await prisma.product.findMany({
    where: { active: true },
    select: { id: true, name: true, barcode: true, price: true, cost: true, stock: true, minStock: true, departmentId: true, pieceOfProductId: true },
  });
  if (products.length === 0) return { windowDays: days, suggestions: [] };

  // Todas las líneas vendidas (histórico) para la última venta, y por ventana
  // para el conteo. 4 000 líneas es barato; si la BD crece se paginará.
  const items = await prisma.saleItem.findMany({
    select: { productId: true, quantity: true, sale: { select: { createdAt: true } } },
  });
  const refunds = await prisma.refund.findMany({ where: { createdAt: { gte: since } }, select: { productId: true, quantity: true } });

  const soldWindow = new Map<number, number>();
  const recent30 = new Map<number, number>();
  const prior30 = new Map<number, number>();
  const lastSale = new Map<number, Date>();

  for (const it of items) {
    const at = it.sale.createdAt;
    if (at >= since) soldWindow.set(it.productId, (soldWindow.get(it.productId) ?? 0) + it.quantity);
    if (at >= since30) recent30.set(it.productId, (recent30.get(it.productId) ?? 0) + it.quantity);
    else if (at >= sincePrior) prior30.set(it.productId, (prior30.get(it.productId) ?? 0) + it.quantity);
    const prev = lastSale.get(it.productId);
    if (!prev || at > prev) lastSale.set(it.productId, at);
  }
  for (const r of refunds) {
    soldWindow.set(r.productId, (soldWindow.get(r.productId) ?? 0) - r.quantity);
  }

  const ids = products.map((p) => p.id);
  const pendingOrders = await prisma.supplierOrderItem.findMany({
    where: { productId: { in: ids }, supplierOrder: { status: 'pending' } },
    select: { productId: true },
  });
  const pendingSet = new Set(pendingOrders.map((p) => p.productId));

  const wishlist = await prisma.customerWishlistItem.findMany({
    where: { productId: { in: ids } },
    select: { productId: true },
  });
  const wishlistSet = new Set(wishlist.map((w) => w.productId));

  // Producto más vendido de cada departamento en los últimos 30 días (no retirar).
  const deptTop = new Map<number, { productId: number; qty: number }>();
  for (const p of products) {
    if (p.departmentId == null) continue;
    const qty = recent30.get(p.id) ?? 0;
    const cur = deptTop.get(p.departmentId);
    if (qty > 0 && (!cur || qty > cur.qty)) deptTop.set(p.departmentId, { productId: p.id, qty });
  }

  const suggestions: RetireSuggestion[] = [];

  for (const p of products) {
    const unitsSold = soldWindow.get(p.id) ?? 0;
    const last = lastSale.get(p.id);
    const daysSinceLastSale = last ? daysBetween(now, last) : days;
    const unitMargin = p.price - p.cost;
    const marginPct = p.price > 0 ? (unitMargin / p.price) * 100 : 0;

    const penalties: Array<{ reason: string; points: number }> = [];
    if (p.stock === 0) penalties.push({ reason: 'Sin inventario: es candidato a descontinuar, no a retirar', points: -20 });
    if (pendingSet.has(p.id)) penalties.push({ reason: 'Está en pedidos pendientes', points: -15 });
    if (wishlistSet.has(p.id)) penalties.push({ reason: 'Está en listas de deseos de clientes (hay demanda)', points: -10 });
    if (p.pieceOfProductId != null) penalties.push({ reason: 'Es pieza de una caja: retirar la caja arrastra la pieza', points: -10 });
    const top = p.departmentId != null ? deptTop.get(p.departmentId) : undefined;
    if (top && top.productId === p.id) penalties.push({ reason: 'Es lo más vendido de su departamento (30 días)', points: -15 });

    const totalPenalty = penalties.reduce((s, x) => s + x.points, 0);
    const calc = scoreRetirement({
      daysSinceLastSale,
      unitsSold,
      stock: p.stock,
      unitMargin,
      price: p.price,
      daysWindow: days,
      recent30: recent30.get(p.id) ?? 0,
      prior30: prior30.get(p.id) ?? 0,
      penalties: totalPenalty,
    });

    if (calc.verdict === 'keep') continue;

    const stockValue = Math.round(p.stock * p.cost * 100) / 100;
    const reason = last
      ? `$${stockValue.toLocaleString('es-MX')} parados en ${p.stock} pzas · sin venta hace ${daysSinceLastSale} días · margen ${marginPct.toFixed(1)} %`
      : `$${stockValue.toLocaleString('es-MX')} parados en ${p.stock} pzas · nunca vendido · margen ${marginPct.toFixed(1)} %`;

    suggestions.push({
      productId: p.id,
      name: p.name,
      barcode: p.barcode,
      departmentId: p.departmentId,
      price: p.price,
      cost: p.cost,
      stock: p.stock,
      minStock: p.minStock,
      unitsSold,
      daysSinceLastSale,
      stockValue,
      marginPct,
      verdict: calc.verdict,
      score: calc.score,
      penalties,
      reason,
      calculation: calc,
    });
  }

  suggestions.sort((a, b) => b.score - a.score || b.stockValue - a.stockValue);
  return { windowDays: days, suggestions: suggestions.slice(0, 100) };
}
