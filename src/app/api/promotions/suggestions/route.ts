import { auth } from "@/lib/auth";
import { isAdminRole } from "@/lib/roles";
import { getPromotionSuggestions } from "@/lib/promo-data";
import { suggestForProduct } from "@/lib/promo-engine";
import { prisma } from "@/lib/db";
import { logAudit, getClientIp } from "@/lib/audit";

// GET /api/promotions/suggestions — propuestas del motor (§8.4), ADMIN.
// ?productId=12&discountPct=20 → opción manual del administrador.
// Aplica los overrides editados en Mensajes y anuncios (tabla ProposalOverride).
export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
  if (!isAdminRole(session.user.role)) return Response.json({ error: "Solo un administrador" }, { status: 403 });

  const url = new URL(request.url);
  const productId = Number(url.searchParams.get("productId") || 0);
  const discountPct = Number(url.searchParams.get("discountPct") || 0);

  try {
    if (productId > 0 && discountPct > 0) {
      const p = await prisma.product.findUnique({ where: { id: productId }, select: { id: true, name: true, stock: true, cost: true, price: true } });
      if (!p) return Response.json({ error: "Producto no encontrado" }, { status: 404 });
      const now = new Date();
      const since = new Date(now.getTime() - 30 * 86_400_000);
      const sold = await prisma.saleItem.aggregate({ where: { productId, sale: { createdAt: { gte: since } } }, _sum: { quantity: true } });
      const suggestion = suggestForProduct(
        { productId: p.id, name: p.name, stock: p.stock, cost: p.cost, price: p.price, avgDailySales: (sold._sum.quantity ?? 0) / 30 },
        discountPct
      );
      return Response.json({ suggestion });
    }

    const result = await getPromotionSuggestions();
    const overrides = await prisma.proposalOverride.findMany();
    const byKey = new Map(overrides.map((o) => [`${o.kind}:${o.productId ?? 0}`, o]));
    const suggestions = result.suggestions.map((s) => {
      const o = byKey.get(`${s.kind}:${s.productId ?? 0}`);
      if (!o) return s;
      return {
        ...s,
        title: o.title || s.title,
        reason: o.reason || s.reason,
        discountPct: o.discountPct ?? s.discountPct,
        audienceHint: o.audienceHint || s.audienceHint,
        body: o.body,
        edited: true,
      };
    });
    return Response.json({ ...result, suggestions });
  } catch (e) {
    console.error("promo suggestions:", e);
    return Response.json({ error: "Error al calcular las propuestas" }, { status: 500 });
  }
}

// PUT /api/promotions/suggestions — ADMIN guarda o restaura (reset) el override
// de una propuesta. Body: { kind, productId?, title?, reason?, discountPct?, body?, audienceHint?, reset? }
export async function PUT(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
    if (!isAdminRole(session.user.role)) return Response.json({ error: "Solo un administrador" }, { status: 403 });

    const body = (await request.json().catch(() => null)) as {
      kind?: string; productId?: number | null; title?: string; reason?: string;
      discountPct?: number | null; body?: string; audienceHint?: string; reset?: boolean;
    } | null;
    const kind = String(body?.kind || "").trim();
    if (!kind) return Response.json({ error: "Falta el tipo de propuesta" }, { status: 400 });
    const productId = typeof body?.productId === "number" && Number.isInteger(body.productId) && body.productId > 0 ? body.productId : null;

    if (body?.reset === true) {
      await prisma.proposalOverride.deleteMany({ where: { kind, productId } });
      void logAudit({
        userId: parseInt(session.user.id, 10), userName: session.user.name, userRole: session.user.role,
        action: "delete", entity: "proposal_override", entityId: 0,
        description: `Propuesta restaurada: ${kind}${productId ? ` #${productId}` : ""}`,
        ip: getClientIp(request),
      });
      return Response.json({ ok: true, reset: true });
    }

    const rawDisc = body?.discountPct as unknown;
    const discountPct = rawDisc === null || rawDisc === undefined || rawDisc === "" ? null : Number(rawDisc);
    if (discountPct !== null && (!Number.isFinite(discountPct) || discountPct < 0 || discountPct > 90)) {
      return Response.json({ error: "El descuento propuesto debe estar entre 0 y 90 %" }, { status: 400 });
    }
    const data = {
      title: String(body?.title || "").trim().slice(0, 120),
      reason: String(body?.reason || "").trim().slice(0, 600),
      discountPct,
      body: String(body?.body || "").trim().slice(0, 1000),
      audienceHint: String(body?.audienceHint || "").trim().slice(0, 300),
      updatedById: parseInt(session.user.id, 10),
    };
    const saved = await prisma.proposalOverride.upsert({
      where: { kind_productId: { kind, productId: productId ?? 0 } },
      update: data,
      create: { kind, productId, ...data },
    });
    void logAudit({
      userId: parseInt(session.user.id, 10), userName: session.user.name, userRole: session.user.role,
      action: "update", entity: "proposal_override", entityId: saved.id,
      description: `Propuesta editada: ${kind}${productId ? ` #${productId}` : ""}`,
      details: data,
      ip: getClientIp(request),
    });
    return Response.json({ ok: true, override: saved });
  } catch (e) {
    console.error("promo suggestions PUT:", e);
    return Response.json({ error: "Error al guardar la propuesta" }, { status: 500 });
  }
}
