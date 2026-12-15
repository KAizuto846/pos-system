import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { logAudit, getClientIp } from "@/lib/audit";
import { isAdminRole } from "@/lib/roles";
import { normalizeRuleBody, negativeMarginConflict } from "@/lib/discount-rules";

// GET /api/discounts — reglas con su uso del mes (aplicaciones y dinero dado).
export async function GET() {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });

    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const [rules, usage] = await Promise.all([
      prisma.discountRule.findMany({ orderBy: [{ priority: "desc" }, { id: "asc" }] }),
      prisma.saleDiscount.groupBy({
        by: ["ruleId"],
        where: { createdAt: { gte: monthStart } },
        _count: { _all: true },
        _sum: { amount: true },
      }),
    ]);
    const usageByRule = new Map(usage.map((u) => [u.ruleId ?? 0, { uses: u._count._all, amount: u._sum.amount ?? 0 }]));

    return Response.json({
      rules: rules.map((r) => ({
        ...r,
        monthUses: usageByRule.get(r.id)?.uses ?? 0,
        monthAmount: Math.round((usageByRule.get(r.id)?.amount ?? 0) * 100) / 100,
      })),
    });
  } catch (e) {
    console.error("discounts GET:", e);
    return Response.json({ error: "Error al cargar las reglas" }, { status: 500 });
  }
}

// POST /api/discounts — crear regla (solo ADMIN). Rechaza si dejaría margen
// negativo en algún producto, con el número exacto.
export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
    if (!isAdminRole(session.user.role)) {
      return Response.json({ error: "Solo un administrador puede crear reglas de descuento" }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return Response.json({ error: "Cuerpo inválido" }, { status: 400 });

    const { error, rule } = normalizeRuleBody(body);
    if (error || !rule) return Response.json({ error: error ?? "Regla inválida" }, { status: 400 });

    const conflict = await negativeMarginConflict(rule);
    if (conflict) {
      return Response.json(
        {
          error: `Con esa regla «${conflict.name}» quedaría a $${conflict.newPrice.toFixed(2)} y cuesta $${conflict.cost.toFixed(2)}: margen negativo`,
          conflict,
        },
        { status: 400 }
      );
    }

    const created = await prisma.discountRule.create({
      data: {
        name: rule.name,
        kind: rule.kind,
        value: rule.value,
        scope: rule.scope,
        scopeIds: JSON.stringify(rule.scopeIds),
        conditions: JSON.stringify(rule.conditions),
        autoApply: rule.autoApply,
 cashierAllowed: rule.cashierAllowed,
        couponCode: rule.couponCode,
        maxDiscountAmount: rule.maxDiscountAmount,
        priority: rule.priority,
        stackable: rule.stackable,
        costGuard: rule.costGuard ? JSON.stringify(rule.costGuard) : null,
        active: rule.active,
        createdById: parseInt(session.user.id, 10),
      },
    });

    void logAudit({
      userId: parseInt(session.user.id, 10),
      userName: session.user.name,
      userRole: session.user.role,
      action: "create",
      entity: "discount_rule",
      entityId: created.id,
      description: `Regla de descuento creada: ${created.name}`,
      details: { kind: created.kind, value: created.value, scope: created.scope },
      ip: getClientIp(request),
    });

    return Response.json(created, { status: 201 });
  } catch (e: unknown) {
    const code = (e as { code?: string })?.code;
    if (code === "P2002") return Response.json({ error: "Ese código de cupón ya existe" }, { status: 400 });
    console.error("discounts POST:", e);
    return Response.json({ error: "Error al crear la regla" }, { status: 500 });
  }
}
