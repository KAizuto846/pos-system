// Niveles de cliente configurables (DISENO-MEJORAS-13 §10) — capa de BD.
//
// Fuente ÚNICA de umbrales, porcentajes y tope de margen: la tabla
// `loyalty_tiers`. Antes los mismos números estaban escritos a mano en tres
// sitios (este archivo, `pos/page.tsx` y `/api/sales`), así que cambiar un
// nivel dejaba los tres desincronizados. Las reglas puras viven en
// src/lib/loyalty-rules.ts para poder usarlas también en el navegador.
import { prisma } from '@/lib/prisma';
import {
  DEFAULT_LOYALTY_TIERS,
  defaultTier,
  resolveTierKey,
  maxDiscountFor,
  findTier,
  getTierProgress,
  type LoyaltyTierConfig,
} from '@/lib/loyalty-rules';

export { DEFAULT_LOYALTY_TIERS, defaultTier, resolveTierKey, maxDiscountFor, findTier, getTierProgress };
export type { LoyaltyTierConfig };

const TTL_MS = 60_000;
let cache: { at: number; tiers: LoyaltyTierConfig[] } | null = null;

export function invalidateLoyaltyCache() {
  cache = null;
}

/** Siembra los tres niveles actuales (idempotente; no pisa cambios hechos). */
export async function ensureLoyaltyTiersSeeded(): Promise<void> {
  const count = await prisma.loyaltyTier.count();
  if (count > 0) return;
  for (const t of DEFAULT_LOYALTY_TIERS) {
    await prisma.loyaltyTier.upsert({
      where: { key: t.key },
      create: { ...t },
      update: {},
    });
  }
}

export async function getLoyaltyTiers(force = false): Promise<LoyaltyTierConfig[]> {
  if (!force && cache && Date.now() - cache.at < TTL_MS) return cache.tiers;
  try {
    await ensureLoyaltyTiersSeeded();
    const rows = await prisma.loyaltyTier.findMany({ orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] });
    const tiers: LoyaltyTierConfig[] = rows.map((r) => ({
      id: r.id,
      key: r.key,
      label: r.label,
      minSpent: r.minSpent,
      minPurchases: r.minPurchases,
      discountPercent: r.discountPercent,
      marginFloorPct: r.marginFloorPct,
      color: r.color,
      sortOrder: r.sortOrder,
      active: r.active,
      isDefault: r.isDefault,
    }));
    cache = { at: Date.now(), tiers };
    return tiers;
  } catch (e) {
    // Sin tabla (BD vieja) o error de lectura: se usan los valores de fábrica
    // para no romper la venta.
    console.error('[loyalty] usando niveles de fábrica:', e instanceof Error ? e.message : e);
    return DEFAULT_LOYALTY_TIERS.map((t, i) => ({ ...t, id: -(i + 1) }));
  }
}

// Hash a fingerprint string (simulado por ahora)
export async function hashFingerprint(data: string): Promise<string> {
  const encoder = new TextEncoder();
  const buffer = encoder.encode(data);
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
