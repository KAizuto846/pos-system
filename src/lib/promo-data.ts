// Datos reales para el motor de propuestas (§8.4): venta media de 30 días,
// último día con venta, lotes por vencer y clientes inactivos.
import { prisma } from "@/lib/db";
import { suggestPromotions, simulateElasticity, type PromoBatch, type PromoInputs, type PromoProduct, type Suggestion } from "./promo-engine";

const DAY = 86_400_000;

export async function loadPromoInputs(now = new Date(), inactiveDays = 60): Promise<PromoInputs> {
  const since = new Date(now.getTime() - 30 * DAY);
  const [products, sold, lastSales, batches, inactiveCustomers] = await Promise.all([
    prisma.product.findMany({
      where: { active: true, stock: { gt: 0 } },
      select: { id: true, name: true, stock: true, cost: true, price: true, departmentId: true },
      take: 600,
    }),
    prisma.saleItem.groupBy({ by: ["productId"], where: { sale: { createdAt: { gte: since } } }, _sum: { quantity: true } }),
    // Última venta por producto: SaleItem no guarda fecha, se toma de la venta.
    prisma.$queryRaw<Array<{ productId: number | bigint; lastAt: string | Date }>>`
      SELECT si.product_id AS productId, MAX(s.created_at) AS lastAt
      FROM sale_items si JOIN sales s ON s.id = si.sale_id
      GROUP BY si.product_id
    `,
    prisma.productBatch.findMany({
      where: { quantity: { gt: 0 }, expiresAt: { not: null } },
      select: { productId: true, quantity: true, costPrice: true, expiresAt: true, product: { select: { name: true } } },
      take: 400,
    }),
    prisma.customer.count({
      where: { active: true, OR: [{ lastPurchaseAt: { lt: new Date(now.getTime() - inactiveDays * DAY) } }, { lastPurchaseAt: null }] },
    }),
  ]);

  const depts = await prisma.department.findMany({ select: { id: true, name: true } }).catch(() => [] as Array<{ id: number; name: string }>);
  const deptName = new Map(depts.map((d) => [d.id, d.name]));

  const soldBy = new Map(sold.map((s) => [s.productId, s._sum.quantity ?? 0]));
  // SQLite devuelve el MAX como entero (o bigint) en milisegundos: hay que
  // convertirlo antes de pasarlo a Date.
  const toDate = (v: unknown): Date => {
    if (v instanceof Date) return v;
    if (typeof v === "bigint") return new Date(Number(v));
    if (typeof v === "number") return new Date(v);
    return new Date(String(v));
  };
  const lastBy = new Map(lastSales.map((s) => [Number(s.productId), toDate(s.lastAt)]));

  const promoProducts: PromoProduct[] = products.map((p) => ({
    productId: p.id,
    name: p.name,
    stock: p.stock,
    cost: p.cost,
    price: p.price,
    avgDailySales: (soldBy.get(p.id) ?? 0) / 30,
    lastSaleAt: lastBy.get(p.id) ? (lastBy.get(p.id) as Date).toISOString() : null,
    departmentId: p.departmentId,
    departmentName: p.departmentId != null ? deptName.get(p.departmentId) : undefined,
  }));

  const promoBatches: PromoBatch[] = batches
    .filter((b) => b.expiresAt)
    .map((b) => ({
      productId: b.productId,
      productName: b.product?.name || `#${b.productId}`,
      quantity: b.quantity,
      costPrice: b.costPrice,
      expiresAt: (b.expiresAt as Date).toISOString(),
    }));

  return { now, products: promoProducts, batches: promoBatches, inactiveCustomers, inactiveDays };
}

export interface SuggestionWithSimulation extends Suggestion {
  simulation?: ReturnType<typeof simulateElasticity>;
}

/** Sugerencias + simulación de elasticidad para las tarjetas de /mensajes. */
export async function getPromotionSuggestions(now = new Date()): Promise<{ suggestions: SuggestionWithSimulation[]; generatedAt: string }> {
  const inputs = await loadPromoInputs(now);
  const suggestions = suggestPromotions(inputs);
  const byId = new Map(inputs.products.map((p) => [p.productId, p]));

  const withSim: SuggestionWithSimulation[] = suggestions.map((s) => {
    if (s.productId == null) return s;
    const p = byId.get(s.productId);
    if (!p) return s;
    const unitsBase = Math.max(1, Math.round(p.avgDailySales * 30) || p.stock);
    return { ...s, simulation: simulateElasticity({ price: p.price, cost: p.cost, unitsBase, discountPct: s.discountPct }) };
  });

  return { suggestions: withSim, generatedAt: now.toISOString() };
}
