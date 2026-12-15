// Motor único de descuentos (DISENO-MEJORAS-13 §9.2) — puro y testeable.
// Orden determinista:
//   1. se recogen las reglas activas que cumplen alcance y condiciones
//   2. se calcula el monto de cada una sobre el carrito
//   3. se ordenan por prioridad (mayor primero) y, a igual prioridad, monto
//   4. las no «stackable» excluyen a las siguientes (solo gana la primera)
//   5. topes: maxDiscountAmount y costGuard (margen mínimo por línea)
// El POS y el servidor usan ESTA función: el cliente no duplica la lógica.

export type DiscountKind = 'percent' | 'fixed' | 'price' | 'bogo' | 'pack';
export type DiscountScope = 'all' | 'product' | 'department' | 'supplier' | 'tier' | 'cart';

export interface DiscountConditions {
  minTotal?: number;
  minQty?: number;
  maxQty?: number;
  daysOfWeek?: number[]; // 0 = domingo … 6 = sábado
  dateFrom?: string;
  dateTo?: string;
  timeFrom?: string; // "HH:MM"
  timeTo?: string;
  paymentMethods?: string[];
  customerTier?: string[];
  couponCode?: string;
  maxUsesPerCustomer?: number;
  maxUsesTotal?: number;
  firstPurchaseOnly?: boolean;
}

export interface DiscountRuleInput {
  id: number;
  name: string;
  kind: DiscountKind;
  /** percent/fixed/price: número como texto o número. bogo/pack: JSON {buy, pay} o "2x1". */
  value: string | number;
  scope: DiscountScope;
  scopeIds?: number[];
  conditions?: DiscountConditions;
  autoApply?: boolean;
  /** Si es false, un CASHIER no puede aplicarla (§9). */
  cashierAllowed?: boolean;
  couponCode?: string | null;
  maxDiscountAmount?: number | null;
  priority?: number;
  stackable?: boolean;
  active?: boolean;
  costGuard?: { marginPctMin?: number } | null;
  /** Veces que la regla ya se usó en total / por este cliente (para topes). */
  usedTotal?: number;
  usedByCustomer?: number;
}

export interface CartLine {
  productId: number;
  departmentId?: number | null;
  supplierId?: number | null;
  price: number;
  cost: number;
  quantity: number;
}

export interface PricingContext {
 now: Date;
 customerTier?: string | null;
 paymentMethodName?: string | null;
 couponCode?: string | null;
 firstPurchase?: boolean;
 /** Rol que cobra: un CASHIER no aplica reglas con cashierAllowed = false (§9). */
 role?: string | null;
}

export interface AppliedDiscount {
  ruleId: number;
  name: string;
  kind: DiscountKind;
  amount: number;
  /** Total del carrito sobre el que se calculó (para auditoría). */
  base: number;
  scopeRef: string;
  lines: Array<{ productId: number; amount: number }>;
}

export interface PricedLine {
  productId: number;
  price: number;
  cost: number;
  quantity: number;
  discount: number;
  total: number;
  ruleId: number | null;
}

export interface PricingResult {
  lines: PricedLine[];
  discounts: AppliedDiscount[];
  subtotal: number;
  discountTotal: number;
  total: number;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

function parsePair(value: string | number): { buy: number; pay: number } | null {
  if (typeof value === 'number') return null;
  const s = String(value).trim();
  // "2x1" o "lleva3paga2"
  const m = /^(\d+)\s*[x×]\s*(\d+)$/i.exec(s);
  if (m) return { buy: Number(m[1]), pay: Number(m[2]) };
  try {
    const j = JSON.parse(s) as { buy?: number; pay?: number };
    if (Number.isInteger(j.buy) && Number.isInteger(j.pay) && (j.buy ?? 0) > 0 && (j.pay ?? 0) >= 0) {
      return { buy: Number(j.buy), pay: Number(j.pay) };
    }
  } catch {
    // no es JSON
  }
  return null;
}

function num(value: string | number): number {
  return typeof value === 'number' ? value : Number(String(value).replace(/[^0-9.\-]/g, ''));
}

function parseHHMM(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const minutes = Number(m[1]) * 60 + Number(m[2]);
  return minutes >= 0 && minutes < 24 * 60 ? minutes : null;
}

/** ¿La regla cubre esta línea? (alcance) */
export function ruleMatchesLine(rule: DiscountRuleInput, line: CartLine): boolean {
  const ids = rule.scopeIds ?? [];
  if (rule.scope === 'all' || rule.scope === 'cart' || rule.scope === 'tier') return true;
  if (rule.scope === 'product') return ids.includes(line.productId);
  if (rule.scope === 'department') return line.departmentId != null && ids.includes(line.departmentId);
  if (rule.scope === 'supplier') return line.supplierId != null && ids.includes(line.supplierId);
  return false;
}

/** ¿Se cumplen las condiciones de la regla (fecha, día, hora, mínimos, tier, pago, cupón, usos)? */
export function ruleConditionsMet(
  rule: DiscountRuleInput,
  lines: CartLine[],
  ctx: PricingContext
): { ok: boolean; reason?: string } {
  const c = rule.conditions ?? {};
  const subtotal = lines.reduce((s, l) => s + l.price * l.quantity, 0);
  const qty = lines.reduce((s, l) => s + l.quantity, 0);

  if (c.minTotal != null && subtotal < c.minTotal) return { ok: false, reason: `mínimo de compra $${c.minTotal}` };
  if (c.minQty != null && qty < c.minQty) return { ok: false, reason: `mínimo ${c.minQty} piezas` };
  if (c.maxQty != null && qty > c.maxQty) return { ok: false, reason: `máximo ${c.maxQty} piezas` };

  const now = ctx.now;
  if (c.daysOfWeek && c.daysOfWeek.length > 0 && !c.daysOfWeek.includes(now.getDay())) {
    return { ok: false, reason: 'día de la semana no aplica' };
  }
  if (c.dateFrom) {
    const from = new Date(c.dateFrom);
    if (!isNaN(from.getTime()) && now.getTime() < from.getTime()) return { ok: false, reason: 'antes de la vigencia' };
  }
  if (c.dateTo) {
    const to = new Date(c.dateTo);
    if (!isNaN(to.getTime()) && now.getTime() > to.getTime()) return { ok: false, reason: 'fuera de vigencia' };
  }
  if (c.timeFrom || c.timeTo) {
    const minutes = now.getHours() * 60 + now.getMinutes();
    const from = c.timeFrom ? parseHHMM(c.timeFrom) : null;
    const to = c.timeTo ? parseHHMM(c.timeTo) : null;
    if (from != null && to != null) {
      // ventana que puede cruzar medianoche
      const inside = from <= to ? minutes >= from && minutes <= to : minutes >= from || minutes <= to;
      if (!inside) return { ok: false, reason: 'fuera del horario' };
    } else if (from != null && minutes < from) {
      return { ok: false, reason: 'fuera del horario' };
    } else if (to != null && minutes > to) {
      return { ok: false, reason: 'fuera del horario' };
    }
  }
  if (c.paymentMethods && c.paymentMethods.length > 0) {
    if (!ctx.paymentMethodName || !c.paymentMethods.includes(ctx.paymentMethodName)) {
      return { ok: false, reason: 'método de pago no aplica' };
    }
  }
  if (c.customerTier && c.customerTier.length > 0) {
    if (!ctx.customerTier || !c.customerTier.includes(ctx.customerTier)) {
      return { ok: false, reason: 'nivel de cliente no aplica' };
    }
  }
  if (c.firstPurchaseOnly && !ctx.firstPurchase) return { ok: false, reason: 'solo primera compra' };
  if (c.maxUsesTotal != null && (rule.usedTotal ?? 0) >= c.maxUsesTotal) return { ok: false, reason: 'usos agotados' };
  if (c.maxUsesPerCustomer != null && (rule.usedByCustomer ?? 0) >= c.maxUsesPerCustomer) {
    return { ok: false, reason: 'este cliente ya la usó' };
  }
  if (rule.couponCode) {
    if (!ctx.couponCode || ctx.couponCode.trim().toUpperCase() !== rule.couponCode.trim().toUpperCase()) {
      return { ok: false, reason: 'requiere cupón' };
    }
  }
  return { ok: true };
}

function lineAmountForRule(rule: DiscountRuleInput, lines: CartLine[]): { amount: number; perLine: Array<{ productId: number; amount: number }>; base: number } {
  const matched = lines.filter((l) => ruleMatchesLine(rule, l));
  if (matched.length === 0) return { amount: 0, perLine: [], base: 0 };
  const base = round2(matched.reduce((s, l) => s + l.price * l.quantity, 0));
  const perLine: Array<{ productId: number; amount: number }> = [];

  if (rule.kind === 'percent' || rule.kind === 'fixed' || rule.kind === 'price') {
    if (rule.scope === 'cart' || rule.scope === 'all' || rule.scope === 'tier') {
      // Porcentaje o monto sobre el carrito completo.
      let amount = 0;
      if (rule.kind === 'percent') amount = round2((base * num(rule.value)) / 100);
      else if (rule.kind === 'fixed') amount = round2(num(rule.value));
      else {
        // precio fijo: "todo el carrito a $X" no tiene sentido; se aplica por pieza
        const beneficialUnit = (line: CartLine) => Math.max(0, line.price - num(rule.value));
        for (const l of matched) perLine.push({ productId: l.productId, amount: round2(beneficialUnit(l) * l.quantity) });
        amount = round2(perLine.reduce((s, p) => s + p.amount, 0));
      }
      if (rule.kind !== 'price') {
        // repartir proporcional al importe de cada línea
        for (const l of matched) {
          const share = base > 0 ? ((l.price * l.quantity) / base) * amount : 0;
          perLine.push({ productId: l.productId, amount: round2(share) });
        }
      }
      return { amount: round2(amount), perLine, base };
    }
    // Alcance por producto/departamento/proveedor: por pieza de las líneas que casan.
    let amount = 0;
    for (const l of matched) {
      let lineAmount = 0;
      if (rule.kind === 'percent') lineAmount = (l.price * l.quantity * num(rule.value)) / 100;
      else if (rule.kind === 'fixed') lineAmount = num(rule.value) * l.quantity;
      else lineAmount = Math.max(0, l.price - num(rule.value)) * l.quantity;
      lineAmount = Math.min(lineAmount, l.price * l.quantity);
      perLine.push({ productId: l.productId, amount: round2(lineAmount) });
      amount += lineAmount;
    }
    return { amount: round2(amount), perLine, base };
  }

  // bogo / pack: lleva N paga M. Se cobran M por cada bloque de N; las piezas
  // gratis son las más baratas del bloque (redondeo a favor del cliente).
  const pair = parsePair(rule.value);
  if (!pair || pair.buy <= 0 || pair.pay >= pair.buy) return { amount: 0, perLine: [], base };
  let amount = 0;
  for (const l of matched) {
    const freeUnits = Math.floor(l.quantity / pair.buy) * (pair.buy - pair.pay);
    const lineAmount = Math.min(freeUnits * l.price, l.price * l.quantity);
    perLine.push({ productId: l.productId, amount: round2(lineAmount) });
    amount += lineAmount;
  }
  return { amount: round2(amount), perLine, base };
}

/**
 * Aplica todas las reglas al carrito. Devuelve el desglose completo y las
 * líneas con su descuento. Nunca deja una línea por debajo del costo cuando la
 * regla trae costGuard.
 */
export function priceCart(lines: CartLine[], rules: DiscountRuleInput[], ctx: PricingContext): PricingResult {
  const subtotal = round2(lines.reduce((s, l) => s + l.price * l.quantity, 0));

  const eligible = rules.filter((r) => {
  if (r.active === false) return false;
  if (!r.autoApply && !r.couponCode) return false;
  if (ctx.role === "CASHIER" && r.cashierAllowed === false) return false;
  return ruleConditionsMet(r, lines, ctx).ok;
  });

  // Candidatos con su monto calculado (solo los que dan algo).
  const candidates = eligible
    .map((rule) => {
      const res = lineAmountForRule(rule, lines);
      return { rule, ...res };
    })
    .filter((c) => c.amount > 0)
    .sort((a, b) => (b.rule.priority ?? 0) - (a.rule.priority ?? 0) || b.amount - a.amount);

  // Estado por línea para respetar topes y costGuard de forma acumulativa.
  const lineDiscount = new Map<number, number>();
  const lineRule = new Map<number, number>();
  const applied: AppliedDiscount[] = [];
  let discountTotal = 0;

  for (const cand of candidates) {
    const rule = cand.rule;
    let amount = cand.amount;
    const perLine: Array<{ productId: number; amount: number }> = [];

    for (const p of cand.perLine) {
      const line = lines.find((l) => l.productId === p.productId);
      if (!line) continue;
      const lineTotal = line.price * line.quantity;
      const already = lineDiscount.get(p.productId) ?? 0;
      let want = p.amount;

      // Tope por venta de la regla: se escala solo si hay varias líneas.
      if (rule.maxDiscountAmount != null && cand.amount > rule.maxDiscountAmount) {
        want = (p.amount / cand.amount) * rule.maxDiscountAmount;
      }
      // costGuard: el precio final de la línea no puede quedar bajo
      // costo × (1 + margen mínimo %).
      const guard = rule.costGuard?.marginPctMin;
      if (guard != null) {
        const floor = line.cost * (1 + guard / 100) * line.quantity;
        const maxAllowed = Math.max(0, lineTotal - floor - already);
        if (want > maxAllowed) want = maxAllowed;
      }
      // No se puede descontar más de lo que queda por descontar en la línea.
      want = Math.max(0, Math.min(want, lineTotal - already));
      if (want <= 0.004) continue;

      const newTotal = round2(already + want);
      lineDiscount.set(p.productId, newTotal);
      lineRule.set(p.productId, rule.id);
      perLine.push({ productId: p.productId, amount: round2(want) });
      amount = round2(amount - p.amount + want);
    }

    if (perLine.length === 0 || amount <= 0.004) continue;

    applied.push({
      ruleId: rule.id,
      name: rule.name,
      kind: rule.kind,
      amount: round2(amount),
      base: cand.base,
      scopeRef: rule.scopeIds && rule.scopeIds.length ? `${rule.scope}:${rule.scopeIds.join(',')}` : rule.scope,
      lines: perLine,
    });
    discountTotal = round2(discountTotal + amount);

    // Las reglas no acumulables cortan la pila: ya no se evalúan las siguientes.
    if (rule.stackable === false) break;
  }

  const pricedLines: PricedLine[] = lines.map((l) => {
    const d = round2(lineDiscount.get(l.productId) ?? 0);
    const total = round2(l.price * l.quantity - d);
    return {
      productId: l.productId,
      price: l.price,
      cost: l.cost,
      quantity: l.quantity,
      discount: d,
      total,
      ruleId: lineRule.get(l.productId) ?? null,
    };
  });

  return {
    lines: pricedLines,
    discounts: applied,
    subtotal,
    discountTotal: round2(Math.min(discountTotal, subtotal)),
    total: round2(Math.max(0, subtotal - discountTotal)),
  };
}
