// Motor de propuestas de promoción (DISENO-MEJORAS-13 §8.4). Puro y explicable:
// cada sugerencia trae motivo, cifras y descuento propuesto. NO ejecuta nada.
//
// Detectores:
//  1. Caducidad (FEFO): lotes que vencen a ≤ 60 días.
//  2. Baja rotación: cobertura (stock / venta diaria) > 2× la deseada.
//  3. Stock parado: sin ventas en 60 días con existencia.
//  4. Clientes inactivos: ≥ N sin comprar en 60 días.
//  5. Opción del administrador: quiere promocionar un producto concreto.

export interface PromoProduct {
  productId: number;
  name: string;
  stock: number;
  cost: number;
  price: number;
  avgDailySales: number;
  lastSaleAt?: string | null;
  departmentId?: number | null;
  departmentName?: string;
}

export interface PromoBatch {
  productId: number;
  productName: string;
  quantity: number;
  costPrice: number;
  expiresAt: string;
}

export interface PromoInputs {
  now: Date;
  products: PromoProduct[];
  batches: PromoBatch[];
  inactiveCustomers: number;
  inactiveDays?: number;
  desiredCoverageDays?: number;
  minMarginPct?: number;
  maxExpiryDays?: number;
}

export type SuggestionKind = "caducidad" | "baja_rotacion" | "stock_parado" | "inactivos" | "manual";

export interface Suggestion {
  kind: SuggestionKind;
  productId?: number;
  productName?: string;
  title: string;
  reason: string;
  discountPct: number;
  marginNowPct: number;
  marginAfterPct: number;
  urgency: "alta" | "media" | "baja";
  /** Cifras usadas en el cálculo, para mostrarlas en la tarjeta. */
  numbers: Record<string, number | string>;
  audienceHint: string;
}

export interface ElasticityInput {
  price: number;
  cost: number;
  unitsBase: number;
  discountPct: number;
  elasticity?: number;
}

export interface ElasticityResult {
  unitsNew: number;
  marginNow: number;
  marginNew: number;
  revenueNew: number;
  note: string;
}

const clamp = (min: number, max: number, v: number) => Math.min(max, Math.max(min, v));
const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

export function marginPct(price: number, cost: number): number {
  return price > 0 ? ((price - cost) / price) * 100 : 0;
}

/** Descuento máximo que deja el margen mínimo pedido (% sobre el precio). */
export function maxDiscountForMargin(price: number, cost: number, minMarginPct: number): number {
  if (price <= 0) return 0;
  const floor = cost * (1 + minMarginPct / 100);
  return clamp(0, 100, ((price - floor) / price) * 100);
}

/**
 * «Si el precio baja d%, se espera vender +e×d%». e = 1.5 por defecto: es un
 * SUPUESTO etiquetado, no una promesa.
 */
export function simulateElasticity(input: ElasticityInput): ElasticityResult {
  const e = input.elasticity ?? 1.5;
  const d = clamp(0, 90, input.discountPct) / 100;
  const unitsNew = Math.round(input.unitsBase * (1 + e * d));
  const marginNow = round2((input.price - input.cost) * input.unitsBase);
  const newPrice = input.price * (1 - d);
  const marginNew = round2((newPrice - input.cost) * unitsNew);
  return {
    unitsNew,
    marginNow,
    marginNew,
    revenueNew: round2(newPrice * unitsNew),
    note: `Supuesto: elasticidad ${e} (si el precio baja ${round1(input.discountPct)}%, se vende +${round1(e * input.discountPct)}%). Es una estimación, no una promesa.`,
  };
}

export function suggestPromotions(input: PromoInputs): Suggestion[] {
  const now = input.now.getTime();
  const desired = input.desiredCoverageDays ?? 14;
  const minMargin = input.minMarginPct ?? 15;
  const maxExpiry = input.maxExpiryDays ?? 60;
  const out: Suggestion[] = [];
  const byId = new Map(input.products.map((p) => [p.productId, p]));

  // 1. Caducidad (FEFO)
  for (const b of input.batches) {
    if (!b.expiresAt) continue;
    const daysLeft = Math.floor((new Date(b.expiresAt).getTime() - now) / 86_400_000);
    if (daysLeft < 0 || daysLeft > maxExpiry) continue;
    const p = byId.get(b.productId);
    const price = p?.price ?? 0;
    const cost = p?.cost ?? b.costPrice;
    const risk = round2(b.quantity * cost);
    const raw = 100 * (1 - daysLeft / maxExpiry) * 0.5; // 0 días → 50 %
    let d = clamp(10, 50, raw);
    const cap = maxDiscountForMargin(price, cost, minMargin);
    d = Math.min(d, cap);
    if (d <= 0) continue;
    out.push({
      kind: "caducidad",
      productId: b.productId,
      productName: b.productName,
      title: `${b.productName}: vence en ${daysLeft} día(s)`,
      reason: `Lote con ${b.quantity} pieza(s) a ${daysLeft} días de caducar; valor en riesgo $${risk.toFixed(2)}. Se propone −${round1(d)} % para moverlo antes de la fecha.`,
      discountPct: round1(d),
      marginNowPct: round1(marginPct(price, cost)),
      marginAfterPct: round1(marginPct(price * (1 - d / 100), cost)),
      urgency: daysLeft <= 15 ? "alta" : daysLeft <= 35 ? "media" : "baja",
      numbers: { diasRestantes: daysLeft, piezas: b.quantity, valorEnRiesgo: risk, precio: round2(price), costo: round2(cost) },
      audienceHint: "Clientes con el producto en su lista de deseos y clientes activos del departamento",
    });
  }

  // 2. Baja rotación y 3. Stock parado
  for (const p of input.products) {
    if (p.stock <= 0 || p.price <= 0) continue;
    const cap = maxDiscountForMargin(p.price, p.cost, minMargin);
    if (cap <= 0) continue;

    if (p.avgDailySales > 0) {
      const coverage = p.stock / p.avgDailySales;
      if (coverage > desired * 2) {
        const raw = (1 - desired / coverage) * 100;
        const d = Math.min(clamp(5, 40, raw), cap);
        if (d <= 0) continue;
        out.push({
          kind: "baja_rotacion",
          productId: p.productId,
          productName: p.name,
          title: `${p.name}: cobertura de ${round1(coverage)} días`,
          reason: `Vende ${round1(p.avgDailySales)}/día y hay ${p.stock} piezas: alcanza para ${round1(coverage)} días (más del doble de lo deseado, ${desired}). Se propone −${round1(d)} % para bajar a la cobertura objetivo sin cruzar el margen mínimo.`,
          discountPct: round1(d),
          marginNowPct: round1(marginPct(p.price, p.cost)),
          marginAfterPct: round1(marginPct(p.price * (1 - d / 100), p.cost)),
          urgency: coverage > desired * 4 ? "alta" : "media",
          numbers: { stock: p.stock, ventaDiaria: round1(p.avgDailySales), coberturaDias: round1(coverage), coberturaDeseada: desired, valorEnRiesgo: round2(p.stock * p.cost) },
          audienceHint: "Clientes que compraron el producto o su departamento",
        });
        continue;
      }
    } else {
      // Stock parado: sin ventas y última venta > 60 días (o nunca).
      const last = p.lastSaleAt ? new Date(p.lastSaleAt).getTime() : 0;
      const daysSince = last ? Math.floor((now - last) / 86_400_000) : null;
      if (last === 0 || (daysSince !== null && daysSince > 60)) {
        const lowCost = p.price < 50;
        const d = Math.min(lowCost ? 50 : 25, cap);
        if (d <= 0) continue;
        out.push({
          kind: "stock_parado",
          productId: p.productId,
          productName: p.name,
          title: `${p.name}: ${p.stock} piezas sin venta${daysSince !== null ? ` desde hace ${daysSince} días` : " (nunca vendido)"}`,
          reason: `Capital detenido: ${p.stock} × $${p.cost.toFixed(2)} = $${(p.stock * p.cost).toFixed(2)}. ${lowCost ? "Es de bajo costo: se propone 2×1 (equivale a −50 % en la segunda pieza)." : `Se propone −${round1(d)} % (liquidación) respetando el margen mínimo.`}`,
          discountPct: round1(d),
          marginNowPct: round1(marginPct(p.price, p.cost)),
          marginAfterPct: round1(marginPct(p.price * (1 - d / 100), p.cost)),
          urgency: "media",
          numbers: { stock: p.stock, valorInmovilizado: round2(p.stock * p.cost), diasSinVenta: daysSince ?? -1 },
          audienceHint: lowCost ? "Clientes activos del departamento (2×1)" : "Clientes con el departamento en su historial",
        });
      }
    }
  }

  // 4. Clientes inactivos
  if (input.inactiveCustomers >= 10) {
    out.push({
      kind: "inactivos",
      productId: undefined,
      productName: undefined,
      title: `${input.inactiveCustomers} clientes sin comprar en ${input.inactiveDays ?? 60} días`,
      reason: `Hay ${input.inactiveCustomers} clientes que no compran desde hace ${input.inactiveDays ?? 60} días o más. Se propone una campaña de reactivación con −10 % (o un producto de su departamento habitual).`,
      discountPct: 10,
      marginNowPct: 0,
      marginAfterPct: 0,
      urgency: "media",
      numbers: { clientesInactivos: input.inactiveCustomers, dias: input.inactiveDays ?? 60 },
      audienceHint: "Clientes inactivos con consentimiento de marketing",
    });
  }

  const order = { alta: 0, media: 1, baja: 2 } as const;
  return out.sort((a, b) => order[a.urgency] - order[b.urgency] || b.discountPct - a.discountPct);
}

/** Opción del administrador: «quiero promocionar X» con un descuento dado. */
export function suggestForProduct(p: PromoProduct, discountPct: number, minMarginPct = 15): Suggestion | null {
  if (p.stock <= 0 || p.price <= 0) return null;
  const cap = maxDiscountForMargin(p.price, p.cost, minMarginPct);
  const d = clamp(1, 90, discountPct);
  if (d > cap) {
    return {
      kind: "manual",
      productId: p.productId,
      productName: p.name,
      title: `${p.name}: −${round1(d)} % deja margen negativo`,
      reason: `Con margen mínimo ${minMarginPct} %, el descuento máximo es ${round1(cap)} %. Propuesta ajustada a −${round1(cap)} %.`,
      discountPct: round1(cap),
      marginNowPct: round1(marginPct(p.price, p.cost)),
      marginAfterPct: round1(marginPct(p.price * (1 - cap / 100), p.cost)),
      urgency: "media",
      numbers: { descuentoPedido: round1(d), descuentoMaximo: round1(cap), precio: round2(p.price), costo: round2(p.cost) },
      audienceHint: "A elección del administrador",
    };
  }
  return {
    kind: "manual",
    productId: p.productId,
    productName: p.name,
    title: `${p.name}: −${round1(d)} %`,
    reason: `Propuesta manual válida: margen ${round1(marginPct(p.price * (1 - d / 100), p.cost))} % (mínimo ${minMarginPct} %).`,
    discountPct: round1(d),
    marginNowPct: round1(marginPct(p.price, p.cost)),
    marginAfterPct: round1(marginPct(p.price * (1 - d / 100), p.cost)),
    urgency: "media",
    numbers: { descuentoPedido: round1(d), precio: round2(p.price), costo: round2(p.cost) },
    audienceHint: "A elección del administrador",
  };
}
