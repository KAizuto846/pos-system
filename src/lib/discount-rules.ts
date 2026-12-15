// Puente entre DiscountRule (BD) y el motor puro de descuentos (§9.2).
import { prisma } from "@/lib/db";
import type { DiscountRuleInput, DiscountKind, DiscountScope, DiscountConditions } from "./pricing";

export const KIND_LABELS: Record<string, string> = {
  percent: "Porcentaje",
  fixed: "Monto fijo",
  price: "Precio fijo",
  bogo: "2×1 / N×M",
  pack: "Lleva N paga M",
};

export const SCOPE_LABELS: Record<string, string> = {
  all: "Todo el catálogo",
  product: "Productos",
  department: "Departamento",
  supplier: "Proveedor",
  tier: "Nivel de cliente",
  cart: "Todo el carrito",
};

const KINDS = new Set(["percent", "fixed", "price", "bogo", "pack"]);
const SCOPES = new Set(["all", "product", "department", "supplier", "tier", "cart"]);

export interface RuleRow {
  id: number;
  name: string;
  active: boolean;
  kind: string;
  value: string;
  scope: string;
  scopeIds: string;
  conditions: string;
  autoApply: boolean;
  cashierAllowed: boolean;
  couponCode: string | null;
  maxDiscountAmount: number | null;
  priority: number;
  stackable: boolean;
  costGuard: string | null;
  }

function safeParse<T>(raw: string | null | undefined, fallback: T): T {
  try {
    return (JSON.parse(raw || "") ?? fallback) as T;
  } catch {
    return fallback;
  }
}

export function ruleFromRow(r: RuleRow): DiscountRuleInput {
  return {
    id: r.id,
    name: r.name,
    kind: r.kind as DiscountKind,
    value: r.value,
    scope: r.scope as DiscountScope,
    scopeIds: safeParse<number[]>(r.scopeIds, []),
    conditions: safeParse<DiscountConditions>(r.conditions, {}),
    autoApply: r.autoApply,
    cashierAllowed: r.cashierAllowed,
    couponCode: r.couponCode,
    maxDiscountAmount: r.maxDiscountAmount,
    priority: r.priority,
    stackable: r.stackable,
    active: r.active,
    costGuard: r.costGuard ? safeParse<{ marginPctMin?: number }>(r.costGuard, {}) : null,
  };
}

export async function loadRulesForPricing(): Promise<DiscountRuleInput[]> {
  const rows = await prisma.discountRule.findMany({ where: { active: true }, orderBy: [{ priority: "desc" }, { id: "asc" }] });
  return rows.map((r) => ruleFromRow(r as RuleRow));
}

export interface RuleBody {
  name?: unknown;
  kind?: unknown;
  value?: unknown;
  scope?: unknown;
  scopeIds?: unknown;
  conditions?: unknown;
  autoApply?: unknown;
 cashierAllowed?: unknown;
  couponCode?: unknown;
  maxDiscountAmount?: unknown;
  priority?: unknown;
  stackable?: unknown;
  costGuard?: unknown;
  active?: unknown;
}

export interface NormalizedRule {
  name: string;
  kind: string;
  value: string;
  scope: string;
  scopeIds: number[];
  conditions: DiscountConditions;
  autoApply: boolean;
  cashierAllowed: boolean;
  couponCode: string | null;
  maxDiscountAmount: number | null;
  priority: number;
  stackable: boolean;
  costGuard: { marginPctMin: number } | null;
  active: boolean;
  }

/** Valida y normaliza el cuerpo de una regla. Devuelve error legible o la regla. */
export function normalizeRuleBody(body: RuleBody): { error?: string; rule?: NormalizedRule } {
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
  if (!name) return { error: "Escribe un nombre para la regla" };

  const kind = String(body.kind || "");
  if (!KINDS.has(kind)) return { error: "Tipo de descuento inválido (percent, fixed, price, bogo, pack)" };
  const scope = String(body.scope || "all");
  if (!SCOPES.has(scope)) return { error: "Alcance inválido" };

  let value = typeof body.value === "number" ? String(body.value) : String(body.value ?? "").trim();
  if (!value) return { error: "Indica el valor de la regla" };

  if (kind === "percent") {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0 || n > 100) return { error: "El porcentaje debe estar entre 0 y 100" };
    value = String(n);
  } else if (kind === "fixed" || kind === "price") {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) return { error: "El monto debe ser un número mayor o igual a 0" };
    value = String(n);
  } else {
    const m = /^(\d+)\s*[x×]\s*(\d+)$/i.exec(value);
    const pair = m ? { buy: Number(m[1]), pay: Number(m[2]) } : safeParse<{ buy?: number; pay?: number }>(value, {});
    const buy = Number(pair.buy);
    const pay = Number(pair.pay);
    if (!Number.isInteger(buy) || !Number.isInteger(pay) || buy < 2 || pay < 0 || pay >= buy) {
      return { error: "Para 2×1 / lleva N paga M usa por ejemplo \"2x1\" o {\"buy\":3,\"pay\":2} con paga < lleva" };
    }
    value = JSON.stringify({ buy, pay });
  }

  const scopeIdsRaw = Array.isArray(body.scopeIds) ? body.scopeIds : [];
  const scopeIds = scopeIdsRaw.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0);
  if ((scope === "product" || scope === "department" || scope === "supplier") && scopeIds.length === 0) {
    return { error: "Elige al menos un elemento para el alcance" };
  }

  const conditions = (body.conditions && typeof body.conditions === "object" ? body.conditions : {}) as DiscountConditions;
  let maxDiscountAmount: number | null = null;
  if (body.maxDiscountAmount !== undefined && body.maxDiscountAmount !== null && body.maxDiscountAmount !== "") {
    maxDiscountAmount = Number(body.maxDiscountAmount);
    if (!Number.isFinite(maxDiscountAmount) || maxDiscountAmount <= 0) return { error: "El tope de descuento debe ser mayor a 0" };
  }

  const priority = Number.isFinite(Number(body.priority)) ? Math.trunc(Number(body.priority)) : 0;

  let costGuard: { marginPctMin: number } | null = null;
  if (body.costGuard && typeof body.costGuard === "object") {
    const g = body.costGuard as { marginPctMin?: unknown };
    if (g.marginPctMin !== undefined && g.marginPctMin !== null && g.marginPctMin !== "") {
      const m = Number(g.marginPctMin);
      if (!Number.isFinite(m) || m < 0 || m > 90) return { error: "El margen mínimo debe estar entre 0 y 90 %" };
      costGuard = { marginPctMin: m };
    }
  }

  const couponCode = typeof body.couponCode === "string" && body.couponCode.trim() ? body.couponCode.trim().toUpperCase().slice(0, 24) : null;

  return {
    rule: {
      name,
      kind,
      value,
      scope,
      scopeIds,
      conditions,
      autoApply: body.autoApply !== false,
      cashierAllowed: body.cashierAllowed !== false,
      couponCode,
      maxDiscountAmount,
      priority,
      stackable: body.stackable !== false,
      costGuard,
      active: body.active !== false,
    },
  };
}

/**
 * Regla que dejaría margen negativo: se rechaza al guardar con el número exacto
 * (§9.5 #6). Solo aplica a reglas de porcentaje/precio fijo con alcance de
 * producto/departamento/proveedor/todo.
 */
export async function negativeMarginConflict(
  rule: NormalizedRule
): Promise<{ name: string; newPrice: number; cost: number } | null> {
  if (rule.kind !== "percent" && rule.kind !== "price") return null;
  const where: Record<string, unknown> = { active: true, stock: { gt: 0 } };
  if (rule.scope === "product") where.id = { in: rule.scopeIds };
  else if (rule.scope === "department") where.departmentId = { in: rule.scopeIds };
  else if (rule.scope === "supplier") where.supplierId = { in: rule.scopeIds };
  else if (rule.scope === "tier") return null;

  const products = await prisma.product.findMany({ where, select: { name: true, price: true, cost: true }, take: 500 });
  for (const p of products) {
    if (p.price <= 0) continue;
    const newPrice = rule.kind === "percent" ? p.price * (1 - Number(rule.value) / 100) : Number(rule.value);
    if (newPrice < p.cost) {
      return { name: p.name, newPrice: Math.round(newPrice * 100) / 100, cost: p.cost };
    }
  }
  return null;
}
