// Cálculo puro de impuestos por regla (sin Prisma). Única fuente de verdad
// para el precio con impuesto: la usan POST /api/sales y el preview del POS.
// Redondeo: hacia arriba al entero (Math.ceil), como en tax-rule.ts.

export interface PricingRule {
  id: number;
  name: string;
  percentage: number;
  active: boolean;
  status: string; // "schedule" | "forced_on" | "forced_off"
  scope: string;
  scopeValue: number | null;
  conditions: { type: string; value: string }[];
 roundAmount?: boolean; // false = NO redondear (precio exacto a 2 decimales)
}

export interface PricingLine {
  productId: number;
  quantity: number;
  basePrice: number;
  supplierId: number | null;
  departmentId: number | null;
}

export interface PricingContext {
  paymentMethodId: number | null;
  hourMinutes: number; // minutos del día (0-1439)
  isRuleActiveNow: (rule: PricingRule) => boolean;
}

export function taxedUnitPrice(percentage: number, base: number, round = true): number {
 if (percentage <= 0 || base <= 0) return base;
 const raw = base * (1 + percentage / 100);
 return round ? Math.ceil(raw) : Math.round(raw * 100) / 100;
}

function hourInRange(range: string, nowMin: number): boolean {
  const [a, b] = range.split("-");
  if (!/^\d{2}:\d{2}$/.test(a ?? "") || !/^\d{2}:\d{2}$/.test(b ?? "")) return true;
  const f = parseInt(a.slice(0, 2), 10) * 60 + parseInt(a.slice(3), 10);
  const t = parseInt(b.slice(0, 2), 10) * 60 + parseInt(b.slice(3), 10);
  return f <= t ? nowMin >= f && nowMin < t : nowMin >= f || nowMin < t;
}

// ¿Se cumplen las condiciones de la regla con la venta completa?
export function conditionsMet(
  rule: PricingRule,
  lines: PricingLine[],
  ctx: PricingContext,
  cartTotal: number
): boolean {
  for (const c of rule.conditions) {
    if (c.type === "MIN_TOTAL") {
      if (!(cartTotal >= (Number(c.value) || 0))) return false;
    } else if (c.type === "PAYMENT") {
      if (String(ctx.paymentMethodId) !== String(c.value)) return false;
    } else if (c.type === "HOUR_RANGE") {
      if (!hourInRange(String(c.value), ctx.hourMinutes)) return false;
    } else if (c.type === "DEPARTMENT") {
      if (!lines.some((l) => l.departmentId === Number(c.value))) return false;
    } else if (c.type === "SUPPLIER") {
      if (!lines.some((l) => l.supplierId === Number(c.value))) return false;
    }
  }
  return true;
}

function scopeMatches(rule: PricingRule, line: PricingLine): boolean {
  switch (rule.scope) {
    case "SUPPLIER":
      return line.supplierId != null && line.supplierId === rule.scopeValue;
    case "DEPARTMENT":
      return line.departmentId != null && line.departmentId === rule.scopeValue;
    case "MIN_PRICE":
      return line.basePrice >= (rule.scopeValue ?? 0);
    default:
      return true;
  }
}

// Aplica las reglas en orden, encadenando precios. Devuelve precio final por producto.
export function priceWithTaxes(
  rules: PricingRule[],
  lines: PricingLine[],
  ctx: PricingContext
): Map<number, number> {
  const cartTotal = lines.reduce((s, l) => s + l.basePrice * l.quantity, 0);
  const prices = new Map<number, number>();
  for (const l of lines) prices.set(l.productId, l.basePrice);

  for (const rule of rules) {
    if (!rule.active || rule.percentage <= 0) continue;
    if (rule.status === "forced_off") continue;
    if (!ctx.isRuleActiveNow(rule)) continue;
    if (!conditionsMet(rule, lines, ctx, cartTotal)) continue;
    for (const l of lines) {
      if (!scopeMatches(rule, l)) continue;
      prices.set(l.productId, taxedUnitPrice(rule.percentage, prices.get(l.productId) ?? l.basePrice, rule.roundAmount !== false));
    }
  }
  return prices;
}
