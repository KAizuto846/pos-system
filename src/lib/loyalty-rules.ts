// Reglas de fidelización PURAS (sin Prisma): las usan tanto el servidor
// (src/lib/loyalty.ts) como el cliente (POS, Clientes). Un solo lugar decide
// cómo se calcula un nivel y cuánto descuenta.
export interface LoyaltyTierConfig {
  id: number;
  key: string;
  label: string;
  minSpent: number | null;
  minPurchases: number | null;
  discountPercent: number;
  marginFloorPct: number;
  color: string;
  sortOrder: number;
  active: boolean;
  isDefault: boolean;
}

/** Valores de fábrica (los que tenía el código antes de centralizar). */
export const DEFAULT_LOYALTY_TIERS: Array<Omit<LoyaltyTierConfig, 'id'>> = [
  { key: 'bronze', label: 'Bronce', minSpent: null, minPurchases: 0, discountPercent: 10, marginFloorPct: 33.33, color: 'warn', sortOrder: 1, active: true, isDefault: true },
  { key: 'silver', label: 'Plata', minSpent: null, minPurchases: 10, discountPercent: 20, marginFloorPct: 33.33, color: 'muted', sortOrder: 2, active: true, isDefault: false },
  { key: 'gold', label: 'Oro', minSpent: null, minPurchases: 30, discountPercent: 33.33, marginFloorPct: 33.33, color: 'gold', sortOrder: 3, active: true, isDefault: false },
];

export function defaultTier(tiers: LoyaltyTierConfig[]): LoyaltyTierConfig {
  return tiers.find((t) => t.isDefault) ?? tiers[0];
}

/**
 * Nivel que le corresponde a un cliente. Criterios OR entre umbrales de nivel
 * (cumplir compras O gasto basta).
 */
export function resolveTierKey(
  tiers: LoyaltyTierConfig[],
  customer: { purchaseCount?: number | null; totalSpent?: number | null; tierOverride?: string | null }
): string {
  const fallback = defaultTier(tiers);
  if (!fallback) return 'bronze';
  if (customer.tierOverride && tiers.some((t) => t.key === customer.tierOverride)) {
    return customer.tierOverride;
  }
  const purchaseCount = customer.purchaseCount ?? 0;
  const totalSpent = customer.totalSpent ?? 0;
  let current = fallback;
  for (const tier of tiers) {
    if (!tier.active) continue;
    const hasPurchases = tier.minPurchases !== null && tier.minPurchases !== undefined;
    const hasSpent = tier.minSpent !== null && tier.minSpent !== undefined;
    const meetsPurchases = hasPurchases ? purchaseCount >= (tier.minPurchases as number) : false;
    const meetsSpent = hasSpent ? totalSpent >= (tier.minSpent as number) : false;
    const eligible = hasPurchases || hasSpent ? meetsPurchases || meetsSpent : true;
    if (eligible) current = tier;
  }
  return current.key;
}

/**
 * Descuento por unidad para un producto de un cliente en un nivel:
 * min(precio × pct, margen × tope%). Nunca deja el precio por debajo del costo.
 */
export function maxDiscountFor(price: number, cost: number, tier: LoyaltyTierConfig): number {
  const margin = price - cost;
  if (margin <= 0) return 0;
  const tierLimit = (margin * tier.discountPercent) / 100;
  const floorLimit = (margin * tier.marginFloorPct) / 100;
  const amount = Math.min(tierLimit, floorLimit);
  return Math.round(amount * 100) / 100;
}

export function findTier(tiers: LoyaltyTierConfig[], key: string | null | undefined): LoyaltyTierConfig {
  return tiers.find((t) => t.key === key) ?? defaultTier(tiers);
}

/** Siguiente nivel y cuánto falta (para la UI de clientes). */
export function getTierProgress(
  tiers: LoyaltyTierConfig[],
  customer: { purchaseCount?: number | null; totalSpent?: number | null }
): { current: LoyaltyTierConfig; next: LoyaltyTierConfig | null; missingPurchases: number | null; missingSpent: number | null; progressPct: number } {
  const sorted = tiers.filter((t) => t.active).sort((a, b) => a.sortOrder - b.sortOrder);
  const currentKey = resolveTierKey(tiers, customer);
  const idx = sorted.findIndex((t) => t.key === currentKey);
  const current = sorted[idx] ?? defaultTier(tiers);
  const next = idx >= 0 ? sorted[idx + 1] ?? null : null;
  if (!next) return { current, next: null, missingPurchases: null, missingSpent: null, progressPct: 100 };

  const missingPurchases = next.minPurchases != null ? Math.max(0, next.minPurchases - (customer.purchaseCount ?? 0)) : null;
  const missingSpent = next.minSpent != null ? Math.max(0, next.minSpent - (customer.totalSpent ?? 0)) : null;

  let progressPct = 100;
  if (next.minPurchases != null && next.minPurchases > 0) {
    progressPct = Math.min(100, Math.max(0, ((customer.purchaseCount ?? 0) / next.minPurchases) * 100));
  } else if (next.minSpent != null && next.minSpent > 0) {
    progressPct = Math.min(100, Math.max(0, ((customer.totalSpent ?? 0) / next.minSpent) * 100));
  }
  return { current, next, missingPurchases, missingSpent, progressPct };
}
