import { auth } from "@/lib/auth";
import { isAdminRole } from "@/lib/roles";
import { prisma } from "@/lib/db";
import { logAudit, getClientIp } from "@/lib/audit";
import { broadcast } from "@/lib/broadcast";
import { getLoyaltyTiers, invalidateLoyaltyCache } from "@/lib/loyalty";
import { DEFAULT_LOYALTY_TIERS } from "@/lib/loyalty-rules";

type TierInput = {
  key?: unknown;
  label?: unknown;
  minSpent?: unknown;
  minPurchases?: unknown;
  discountPercent?: unknown;
  marginFloorPct?: unknown;
  color?: unknown;
  sortOrder?: unknown;
  active?: unknown;
  isDefault?: unknown;
};

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function normalizeTier(raw: TierInput, index: number) {
  const key = typeof raw.key === "string" ? raw.key.trim().toLowerCase() : "";
  const label = typeof raw.label === "string" ? raw.label.trim() : "";
  const discountPercent = num(raw.discountPercent);
  const marginFloorPct = num(raw.marginFloorPct);
  const minPurchases = num(raw.minPurchases);
  const minSpent = num(raw.minSpent);
  return {
    key,
    label,
    minPurchases: minPurchases === null ? null : Math.max(0, Math.round(minPurchases)),
    minSpent: minSpent === null ? null : Math.max(0, minSpent),
    discountPercent: discountPercent ?? 0,
    marginFloorPct: marginFloorPct ?? 33.33,
    color: typeof raw.color === "string" ? raw.color.slice(0, 30) : "",
    sortOrder: num(raw.sortOrder) ?? index + 1,
    active: raw.active !== false,
    isDefault: raw.isDefault === true,
  };
}

function validate(t: ReturnType<typeof normalizeTier>): string | null {
  if (!/^[a-z0-9_-]{2,30}$/.test(t.key)) return "La clave debe tener 2-30 caracteres (a-z, 0-9, _ o -).";
  if (!t.label) return "El nombre del nivel es obligatorio.";
  if (t.discountPercent < 0 || t.discountPercent > 100) return "El descuento debe estar entre 0 y 100 %.";
  if (t.marginFloorPct <= 0 || t.marginFloorPct > 100) return "El tope de margen debe estar entre 0 y 100 %.";
  return null;
}

// GET /api/loyalty/tiers — niveles configurados (cualquier usuario autenticado:
// el POS y Clientes los necesitan para calcular y mostrar el nivel).
export async function GET() {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    const tiers = await getLoyaltyTiers();
    return Response.json({ tiers });
  } catch (error) {
    console.error("Error reading loyalty tiers:", error);
    return Response.json({ error: "Error al leer niveles" }, { status: 500 });
  }
}

// PUT /api/loyalty/tiers — guarda la lista completa (solo ADMIN).
export async function PUT(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    if (!isAdminRole(session.user.role)) {
      return Response.json({ error: "Solo un administrador puede editar los niveles" }, { status: 403 });
    }

    let body: { tiers?: unknown } = {};
    try {
      body = await request.json();
    } catch {
      return Response.json({ error: "Cuerpo inválido" }, { status: 400 });
    }
    if (!Array.isArray(body.tiers) || body.tiers.length === 0) {
      return Response.json({ error: "Se requiere la lista de niveles" }, { status: 400 });
    }

    const tiers = (body.tiers as TierInput[]).map((raw, index) => normalizeTier(raw, index));
    const seen = new Set<string>();
    for (const t of tiers) {
      const err = validate(t);
      if (err) return Response.json({ error: `${t.label || t.key}: ${err}` }, { status: 400 });
      if (seen.has(t.key)) return Response.json({ error: `Clave duplicada: ${t.key}` }, { status: 400 });
      seen.add(t.key);
    }
    if (tiers.filter((t) => t.isDefault).length > 1) {
      return Response.json({ error: "Solo un nivel puede ser el predeterminado" }, { status: 400 });
    }
    if (!tiers.some((t) => t.isDefault)) tiers[0].isDefault = true;

    const before = await getLoyaltyTiers(true);
    for (const t of tiers) {
      await prisma.loyaltyTier.upsert({
        where: { key: t.key },
        create: t,
        update: {
          label: t.label,
          minPurchases: t.minPurchases,
          minSpent: t.minSpent,
          discountPercent: t.discountPercent,
          marginFloorPct: t.marginFloorPct,
          color: t.color,
          sortOrder: t.sortOrder,
          active: t.active,
          isDefault: t.isDefault,
        },
      });
    }
    // Un solo predeterminado: si se marcó otro, se limpia el resto.
    const defaultKey = tiers.find((t) => t.isDefault)!.key;
    await prisma.loyaltyTier.updateMany({
      where: { key: { not: defaultKey }, isDefault: true },
      data: { isDefault: false },
    });

    invalidateLoyaltyCache();
    broadcast("loyalty:change", { at: new Date().toISOString() });
    await logAudit({
      userId: parseInt(session.user.id, 10),
      userName: session.user.name,
      userRole: session.user.role,
      action: "update",
      entity: "loyalty",
      description: "Niveles de cliente actualizados",
      before: before.map((t) => ({ key: t.key, minPurchases: t.minPurchases, minSpent: t.minSpent, discountPercent: t.discountPercent, marginFloorPct: t.marginFloorPct, active: t.active, isDefault: t.isDefault })),
      after: tiers,
      ip: getClientIp(request),
    });

    return Response.json({ success: true, tiers: await getLoyaltyTiers(true) });
  } catch (error) {
    console.error("Error saving loyalty tiers:", error);
    return Response.json({ error: "Error al guardar niveles" }, { status: 500 });
  }
}

// POST /api/loyalty/tiers — restablece los niveles de fábrica si no hay clientes
// usándolos (o reasigna al predeterminado). Solo ADMIN.
export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    if (!isAdminRole(session.user.role)) {
      return Response.json({ error: "Solo un administrador puede cambiar los niveles" }, { status: 403 });
    }
    const body = await request.json().catch(() => ({}));
    if (body?.action !== "reset") {
      return Response.json({ error: "Acción no reconocida" }, { status: 400 });
    }

    for (const t of DEFAULT_LOYALTY_TIERS) {
      await prisma.loyaltyTier.upsert({ where: { key: t.key }, create: { ...t }, update: { ...t } });
    }
    invalidateLoyaltyCache();
    broadcast("loyalty:change", { at: new Date().toISOString() });
    await logAudit({
      userId: parseInt(session.user.id, 10),
      userName: session.user.name,
      userRole: session.user.role,
      action: "update",
      entity: "loyalty",
      description: "Niveles de cliente restablecidos a los valores de fábrica",
      ip: getClientIp(request),
    });
    return Response.json({ success: true, tiers: await getLoyaltyTiers(true) });
  } catch (error) {
    console.error("Error resetting loyalty tiers:", error);
    return Response.json({ error: "Error al restablecer niveles" }, { status: 500 });
  }
}
