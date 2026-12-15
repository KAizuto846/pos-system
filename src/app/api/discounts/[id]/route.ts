import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { logAudit, getClientIp } from "@/lib/audit";
import { isAdminRole } from "@/lib/roles";
import { normalizeRuleBody, negativeMarginConflict } from "@/lib/discount-rules";

// PATCH /api/discounts/[id] — editar o pausar una regla (ADMIN). El cuerpo
// puede traer solo lo que cambia; se normaliza la regla completa resultante.
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
    if (!isAdminRole(session.user.role)) {
      return Response.json({ error: "Solo un administrador puede modificar reglas" }, { status: 403 });
    }
    const { id } = await params;
    const ruleId = parseInt(id, 10);
    if (isNaN(ruleId)) return Response.json({ error: "ID inválido" }, { status: 400 });

    const existing = await prisma.discountRule.findUnique({ where: { id: ruleId } });
    if (!existing) return Response.json({ error: "Regla no encontrada" }, { status: 404 });

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return Response.json({ error: "Cuerpo inválido" }, { status: 400 });

    // Solo un cambio de interruptor: no revalidar todo.
    if (Object.keys(body).length === 1 && typeof body.active === "boolean") {
      const updated = await prisma.discountRule.update({ where: { id: ruleId }, data: { active: body.active } });
      return Response.json(updated);
    }

    const merged = {
      name: existing.name,
      kind: existing.kind,
      value: existing.value,
      scope: existing.scope,
      scopeIds: JSON.parse(existing.scopeIds || "[]"),
      conditions: JSON.parse(existing.conditions || "{}"),
      autoApply: existing.autoApply,
 cashierAllowed: existing.cashierAllowed,
      couponCode: existing.couponCode,
      maxDiscountAmount: existing.maxDiscountAmount,
      priority: existing.priority,
      stackable: existing.stackable,
      costGuard: existing.costGuard ? JSON.parse(existing.costGuard) : null,
      active: existing.active,
      ...body,
    };
    const { error, rule } = normalizeRuleBody(merged);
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

    const updated = await prisma.discountRule.update({
      where: { id: ruleId },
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
      },
    });

    void logAudit({
      userId: parseInt(session.user.id, 10),
      userName: session.user.name,
      userRole: session.user.role,
      action: "update",
      entity: "discount_rule",
      entityId: ruleId,
      description: `Regla de descuento actualizada: ${updated.name}`,
      ip: getClientIp(request),
    });

    return Response.json(updated);
  } catch (e: unknown) {
    const code = (e as { code?: string })?.code;
    if (code === "P2002") return Response.json({ error: "Ese código de cupón ya existe" }, { status: 400 });
    console.error("discounts PATCH:", e);
    return Response.json({ error: "Error al actualizar la regla" }, { status: 500 });
  }
}

// DELETE /api/discounts/[id] — borrar regla (ADMIN). Los SaleDiscount ya
// aplicados conservan nombre y monto (no se borran en cascada).
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
    if (!isAdminRole(session.user.role)) return Response.json({ error: "Solo un administrador" }, { status: 403 });
    const { id } = await params;
    const ruleId = parseInt(id, 10);
    if (isNaN(ruleId)) return Response.json({ error: "ID inválido" }, { status: 400 });

    const existing = await prisma.discountRule.findUnique({ where: { id: ruleId }, select: { id: true, name: true } });
    if (!existing) return Response.json({ error: "Regla no encontrada" }, { status: 404 });

    await prisma.discountRule.delete({ where: { id: ruleId } });
    void logAudit({
      userId: parseInt(session.user.id, 10),
      userName: session.user.name,
      userRole: session.user.role,
      action: "delete",
      entity: "discount_rule",
      entityId: ruleId,
      description: `Regla de descuento eliminada: ${existing.name}`,
      ip: getClientIp(request),
    });
    return Response.json({ success: true });
  } catch (e) {
    console.error("discounts DELETE:", e);
    return Response.json({ error: "Error al eliminar la regla" }, { status: 500 });
  }
}
