// Cantidades sugeridas para automatizaciones de pedidos (DISENO-MEJORAS-13 §4.4)
// — matemática simple y auditable, en un módulo puro con pruebas.
//
//   ventaMediaDiaria = unidades netas (ventas − reembolsos) de 30 días / 30
//   coberturaDeseada = leadTimeDias + safetyDias
//   cantidad         = ceil(ventaMediaDiaria × coberturaDeseada − stock − enCamino)
//   con piso en (minStock − stock) y redondeo a caja si el producto se pide por caja.

export interface AutomationConfig {
  leadDays?: number;
  safetyDays?: number;
  minMarginPct?: number;
  excludeNoSales?: boolean;
  departmentIds?: number[];
  productIds?: number[];
  action?: 'draft' | 'draft_email' | 'notify_only';
}

export interface AutomationProduct {
  productId: number;
  name: string;
  stock: number;
  minStock: number;
  price: number;
  cost: number;
  avgDailySales: number;
  /** Piezas ya pedidas y no recibidas (pedidos pending). */
  onOrder: number;
  isBox?: boolean;
  unitsPerBox?: number | null;
  departmentId?: number | null;
}

export interface PlannedLine {
  productId: number;
  name: string;
  quantity: number;
  isBox: boolean;
  unitsPerBox: number | null;
  stock: number;
  minStock: number;
  avgDailySales: number;
  onOrder: number;
  explanation: string;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function suggestedQuantity(
  p: AutomationProduct,
  cfg: AutomationConfig
): { quantity: number; explanation: string } {
  const lead = cfg.leadDays ?? 7;
  const safety = cfg.safetyDays ?? 7;
  const coverage = lead + safety;
  const stock = Math.max(0, p.stock);
  const onOrder = Math.max(0, p.onOrder);
  const avg = Math.max(0, p.avgDailySales);

  let raw: number;
  let basis: string;
  if (avg > 0) {
    const target = avg * coverage;
    raw = Math.ceil(target - stock - onOrder);
    basis = `Vendido ${round1(avg)}/día · cobertura ${coverage} días (${lead}+${safety}) · stock ${stock} · en camino ${onOrder}`;
  } else {
    raw = Math.max(0, p.minStock - stock - onOrder);
    basis = `Sin ventas en 30 días · stock ${stock} · mínimo ${p.minStock} · en camino ${onOrder}`;
  }

  // Piso: nunca menos de lo que falta para el mínimo (si ya hay ventas).
  if (avg > 0) {
    raw = Math.max(raw, Math.max(0, p.minStock - stock - onOrder));
  }

  if (raw <= 0) {
    return { quantity: 0, explanation: `${basis} → no hace falta pedir` };
  }

  let quantity = raw;
  const boxed = p.isBox === true && (p.unitsPerBox ?? 0) > 1;
  if (boxed) {
    const per = p.unitsPerBox as number;
    quantity = Math.ceil(raw / per) * per;
    return {
      quantity,
      explanation: `${basis} → pedir ${quantity} (${Math.ceil(raw / per)} caja${Math.ceil(raw / per) > 1 ? 's' : ''} de ${per})`,
    };
  }
  return { quantity, explanation: `${basis} → pedir ${quantity}` };
}

/** Aplica los filtros de la automatización y devuelve las líneas sugeridas. */
export function planOrder(products: AutomationProduct[], cfg: AutomationConfig): PlannedLine[] {
  const out: PlannedLine[] = [];
  for (const p of products) {
    if (cfg.departmentIds && cfg.departmentIds.length > 0) {
      if (p.departmentId == null || !cfg.departmentIds.includes(p.departmentId)) continue;
    }
    if (cfg.productIds && cfg.productIds.length > 0 && !cfg.productIds.includes(p.productId)) continue;
    if (cfg.excludeNoSales && p.avgDailySales <= 0) continue;
    if (cfg.minMarginPct != null) {
      const margin = p.price > 0 ? ((p.price - p.cost) / p.price) * 100 : 0;
      if (margin < cfg.minMarginPct) continue;
    }
    const s = suggestedQuantity(p, cfg);
    if (s.quantity <= 0) continue;
    out.push({
      productId: p.productId,
      name: p.name,
      quantity: s.quantity,
      isBox: p.isBox === true && (p.unitsPerBox ?? 0) > 1,
      unitsPerBox: p.isBox ? p.unitsPerBox ?? null : null,
      stock: p.stock,
      minStock: p.minStock,
      avgDailySales: p.avgDailySales,
      onOrder: p.onOrder,
      explanation: s.explanation,
    });
  }
  return out.sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name));
}

/**
 * Une líneas del mismo producto (varias automatizaciones el mismo día): suma
 * cantidades y conserva la explicación más larga. El pedido se crea por
 * proveedor, no por automatización (§4.6).
 */
export function mergeLines(groups: PlannedLine[][]): PlannedLine[] {
  const byProduct = new Map<number, PlannedLine>();
  for (const lines of groups) {
    for (const l of lines) {
      const prev = byProduct.get(l.productId);
      if (!prev) {
        byProduct.set(l.productId, { ...l });
      } else {
        byProduct.set(l.productId, {
          ...prev,
          quantity: prev.quantity + l.quantity,
          onOrder: prev.onOrder,
          explanation: `${prev.explanation}`,
        });
      }
    }
  }
  return Array.from(byProduct.values());
}
