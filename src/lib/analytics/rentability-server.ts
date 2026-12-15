// Rentabilidad (DISENO-MEJORAS-13 §12) — capa de datos. Las fórmulas viven en
// ./rentability.ts (puras y con pruebas); aquí solo se consultan los datos.
import { prisma } from '@/lib/prisma';
import { grossMargin, breakEven, coverageDays, rotation, hourHeatmap, affinity, ltv } from './rentability';

const DAY = 86_400_000;

function startOfMonth(d = new Date()): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0);
}

export async function getRentability(from: Date, to: Date) {
  const now = new Date();
  const since30 = new Date(now.getTime() - 30 * DAY);
  const since60 = new Date(now.getTime() - 60 * DAY);
  const since90 = new Date(now.getTime() - 90 * DAY);

  const [sales, refundsAgg, expenses, sales60, sales90] = await Promise.all([
    prisma.sale.findMany({
      where: { createdAt: { gte: from, lte: to } },
      select: { id: true, total: true, items: { select: { productId: true, quantity: true, unitCost: true } } },
    }),
    prisma.refund.aggregate({ where: { createdAt: { gte: from, lte: to } }, _sum: { amount: true } }),
    prisma.fixedExpense.findMany({ where: { active: true }, select: { amount: true, frequency: true } }),
    prisma.sale.findMany({ where: { createdAt: { gte: since60 } }, select: { createdAt: true } }),
    prisma.sale.findMany({
      where: { createdAt: { gte: since90 } },
      select: { id: true, items: { select: { productId: true } } },
    }),
  ]);

  let revenue = 0;
  let cogs = 0;
  const soldByProduct = new Map<number, number>();
  for (const s of sales) {
    revenue += s.total;
    for (const it of s.items) {
      cogs += it.unitCost * it.quantity;
      soldByProduct.set(it.productId, (soldByProduct.get(it.productId) ?? 0) + it.quantity);
    }
  }
  const refunds = refundsAgg._sum.amount ?? 0;
  const gm = grossMargin({ revenue, refunds, cogs });
  const tickets = sales.length;
  const ticketAvg = tickets > 0 ? Math.round((revenue / tickets) * 100) / 100 : null;

  // Punto de equilibrio: gastos fijos mensuales vs. costo variable histórico.
  const fixedMonthly =
    Math.round(
      expenses.reduce((sum, e) => sum + (e.frequency === 'WEEKLY' ? (e.amount * 52) / 12 : e.amount), 0) * 100
    ) / 100;
  const ratioFromData = gm.netRevenue > 0 ? cogs / gm.netRevenue : null;
  const variableRatio = ratioFromData ?? 0.6;
  const be = breakEven(fixedMonthly, variableRatio);
  const monthSales = await prisma.sale.aggregate({
    where: { createdAt: { gte: startOfMonth(now) } },
    _sum: { total: true },
  });
  const monthRevenue = monthSales._sum.total ?? 0;
  const peAmount = be.amount;
  const peProgressPct = peAmount && peAmount > 0 ? Math.min(100, Math.round((monthRevenue / peAmount) * 1000) / 10) : null;
  const peMissing = peAmount ? Math.max(0, Math.round((peAmount - monthRevenue) * 100) / 100) : null;

  // Ventas de los últimos 30 días por producto (para cobertura y rotación).
  const sold30Rows = await prisma.saleItem.groupBy({
    by: ['productId'],
    where: { sale: { createdAt: { gte: since30 } } },
    _sum: { quantity: true },
  });
  const sold30 = new Map<number, number>();
  for (const r of sold30Rows) sold30.set(r.productId, r._sum.quantity ?? 0);

  const products = await prisma.product.findMany({
    where: { active: true },
    select: { id: true, name: true, stock: true, cost: true, price: true },
  });

  const immobilized = products
    .map((p) => {
      const capital = Math.round(p.stock * p.cost * 100) / 100;
      const sold = sold30.get(p.id) ?? 0;
      return {
        productId: p.id,
        name: p.name,
        stock: p.stock,
        cost: p.cost,
        capital,
        sold30: sold,
        coverageDays: coverageDays(p.stock, sold, 30),
        rotation: rotation(sold, p.stock, 30),
      };
    })
    .filter((p) => p.stock > 0)
    .sort((a, b) => b.capital - a.capital)
    .slice(0, 10);

  const restock = products
    .map((p) => {
      const sold = sold30.get(p.id) ?? 0;
      const cov = coverageDays(p.stock, sold, 30);
      const rot = rotation(sold, Math.max(1, p.stock), 30);
      const marginPct = p.price > 0 ? ((p.price - p.cost) / p.price) * 100 : 0;
      return {
        productId: p.id,
        name: p.name,
        stock: p.stock,
        coverageDays: cov,
        rotation: rot,
        marginPct: Math.round(marginPct * 10) / 10,
        score: rot && rot > 0 ? Math.round(rot * marginPct * 10) / 10 : 0,
      };
    })
    .filter((p) => p.coverageDays !== null && p.coverageDays < 7)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);

  // Clientes inactivos que valen: sin comprar en 60+ días y en el top 20 % de gasto.
  const customers = await prisma.customer.findMany({
    where: { active: true },
    select: { id: true, name: true, totalSpent: true, lastPurchaseAt: true, purchaseCount: true },
  });
  const spentSorted = customers.map((c) => c.totalSpent).sort((a, b) => a - b);
  const top20Threshold = spentSorted.length > 0 ? spentSorted[Math.floor(spentSorted.length * 0.8)] : 0;
  const inactiveCustomers = customers
    .filter((c) => c.lastPurchaseAt && now.getTime() - c.lastPurchaseAt.getTime() > 60 * DAY)
    .filter((c) => c.totalSpent >= top20Threshold && c.totalSpent > 0)
    .map((c) => ({
      id: c.id,
      name: c.name,
      totalSpent: c.totalSpent,
      purchaseCount: c.purchaseCount,
      daysSince: c.lastPurchaseAt ? Math.floor((now.getTime() - c.lastPurchaseAt.getTime()) / DAY) : null,
    }))
    .sort((a, b) => b.totalSpent - a.totalSpent)
    .slice(0, 10);

  // Horas valle: matriz día×hora de 60 días y horas por debajo de 0.6× la media.
  const heat = hourHeatmap(sales60.map((s) => s.createdAt));
  const total60 = heat.hourTotals.reduce((a, b) => a + b, 0);
  const meanHour = total60 / 24;
  const valleyHours = heat.hourTotals
    .map((count, hour) => ({ hour, count }))
    .filter((h) => meanHour > 0 && h.count > 0 && h.count < meanHour * 0.6)
    .sort((a, b) => a.count - b.count);

  // Afinidad: pares de productos en el mismo ticket (últimos 90 días).
  const ticketsCount = sales90.length;
  const inTicket = new Map<number, number>();
  const pairCount = new Map<string, number>();
  for (const s of sales90) {
    const ids = [...new Set(s.items.map((i) => i.productId))];
    for (const id of ids) inTicket.set(id, (inTicket.get(id) ?? 0) + 1);
    if (ids.length > 1) {
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          const a = Math.min(ids[i], ids[j]);
          const b = Math.max(ids[i], ids[j]);
          const key = `${a}:${b}`;
          pairCount.set(key, (pairCount.get(key) ?? 0) + 1);
        }
      }
    }
  }
  const topIds = new Set(
    [...inTicket.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 25)
      .map(([id]) => id)
  );
  const pairCandidates = [...pairCount.entries()]
    .map(([key, both]) => {
      const [a, b] = key.split(':').map(Number);
      const aff = affinity(inTicket.get(a) ?? 0, inTicket.get(b) ?? 0, both, ticketsCount);
      return aff && aff.lift > 1.3 && both >= 3 && topIds.has(a) && topIds.has(b) ? { a, b, both, ...aff } : null;
    })
    .filter((x): x is { a: number; b: number; both: number; support: number; lift: number } => x !== null)
    .sort((x, y) => y.lift - x.lift)
    .slice(0, 8);
  const pairProductIds = [...new Set(pairCandidates.flatMap((p) => [p.a, p.b]))];
  const pairNames = pairProductIds.length
    ? await prisma.product.findMany({ where: { id: { in: pairProductIds } }, select: { id: true, name: true } })
    : [];
  const nameById = new Map(pairNames.map((p) => [p.id, p.name]));
  const affinityPairs = pairCandidates.map((p) => ({
    a: { id: p.a, name: nameById.get(p.a) ?? `#${p.a}` },
    b: { id: p.b, name: nameById.get(p.b) ?? `#${p.b}` },
    tickets: p.both,
    support: p.support,
    lift: p.lift,
  }));

  // LTV: ticket medio × compras al año × vida esperada (retención observada).
  const customerCount = customers.length;
  const repeatCustomers = customers.filter((c) => c.purchaseCount >= 2).length;
  const retention = customerCount > 0 ? repeatCustomers / customerCount : 0;
  const purchasesPerYear =
    customerCount > 0 && tickets > 0
      ? Math.round(((customers.reduce((s, c) => s + c.purchaseCount, 0) / customerCount) * (365 / Math.max(1, (now.getTime() - from.getTime()) / DAY))) * 10) / 10
      : 0;
  const ltvValue = ltv(ticketAvg ?? 0, purchasesPerYear, retention);

  return {
    period: {
      from: from.toISOString(),
      to: to.toISOString(),
      revenue: Math.round(revenue * 100) / 100,
      refunds: Math.round(refunds * 100) / 100,
      cogs: Math.round(cogs * 100) / 100,
      netRevenue: gm.netRevenue,
      grossMargin: gm.grossMargin,
      marginPct: gm.marginPct,
      tickets,
      ticketAvg,
    },
    breakEven: {
      fixedMonthly,
      variableRatio: Math.round(variableRatio * 1000) / 1000,
      assumedRatio: ratioFromData === null,
      contributionRatio: be.contributionRatio,
      amount: peAmount,
      monthRevenue,
      progressPct: peProgressPct,
      missing: peMissing,
    },
    immobilized,
    restock,
    inactiveCustomers,
    heatmap: heat,
    valleyHours,
    affinity: affinityPairs,
    ltv: {
      ticketAvg,
      purchasesPerYear,
      retention: Math.round(retention * 1000) / 1000,
      value: ltvValue,
    },
  };
}
