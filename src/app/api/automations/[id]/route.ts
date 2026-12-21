import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { logAudit, getClientIp } from "@/lib/audit";
import { isAdminRole } from "@/lib/roles";
import { logChange } from "@/lib/sync-engine";
import { getDeviceId } from "@/lib/sync-utils";

// PATCH/DELETE /api/automations/[id] (ADMIN).
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
    if (!isAdminRole(session.user.role)) return Response.json({ error: "Solo un administrador" }, { status: 403 });

    const { id } = await params;
    const autoId = parseInt(id, 10);
    if (isNaN(autoId)) return Response.json({ error: "ID inválido" }, { status: 400 });

    const existing = await prisma.orderAutomation.findUnique({ where: { id: autoId } });
    if (!existing) return Response.json({ error: "Automatización no encontrada" }, { status: 404 });

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return Response.json({ error: "Cuerpo inválido" }, { status: 400 });

    const data: Record<string, unknown> = {};
    if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim().slice(0, 80);
    if (typeof body.active === "boolean") data.active = body.active;
    if (Array.isArray(body.supplierIds)) {
      const ids = body.supplierIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0);
      if (ids.length === 0) return Response.json({ error: "Elige al menos un proveedor" }, { status: 400 });
      data.supplierIds = JSON.stringify(ids);
    }
    if (body.config && typeof body.config === "object") {
      const prev = JSON.parse(existing.config || "{}");
      const cfg = { ...prev, ...body.config };
      if (!Number.isFinite(Number(cfg.leadDays)) || Number(cfg.leadDays) < 0 || !Number.isFinite(Number(cfg.safetyDays)) || Number(cfg.safetyDays) < 0) {
        return Response.json({ error: "leadDays y safetyDays deben ser números ≥ 0" }, { status: 400 });
      }
      if (cfg.action && !["draft", "draft_email", "notify_only"].includes(String(cfg.action))) {
        return Response.json({ error: "Acción inválida" }, { status: 400 });
      }
      data.config = JSON.stringify(cfg);
    }
    if (body.schedule && typeof body.schedule === "object") {
      const prev = JSON.parse(existing.schedule || "{}");
      const merged = { ...prev, ...body.schedule };
      if (merged.time != null && !/^([01]?\d|2[0-3]):[0-5]\d$/.test(String(merged.time))) {
        return Response.json({ error: "Hora inválida (formato HH:MM)" }, { status: 400 });
      }
      if (merged.dayOfWeek != null && merged.dayOfWeek !== "" &&
        (!Number.isInteger(Number(merged.dayOfWeek)) || Number(merged.dayOfWeek) < 0 || Number(merged.dayOfWeek) > 6)) {
        return Response.json({ error: "dayOfWeek debe ser 0 (domingo) a 6 (sábado)" }, { status: 400 });
      }
      data.schedule = JSON.stringify(merged);
    }

    if (Object.keys(data).length === 0) return Response.json({ error: "Nada que actualizar" }, { status: 400 });
    const updated = await prisma.orderAutomation.update({ where: { id: autoId }, data });

    void logChange(getDeviceId(), "UPDATE", "orderautomation", autoId, {
      id: updated.id,
      name: updated.name,
      active: updated.active,
      supplierIds: updated.supplierIds,
      trigger: updated.trigger,
      schedule: updated.schedule,
      config: updated.config,
    });

    void logAudit({
      userId: parseInt(session.user.id, 10),
      userName: session.user.name,
      userRole: session.user.role,
      action: "update",
      entity: "order_automation",
      entityId: autoId,
      description: `Automatización de pedidos actualizada: ${updated.name}`,
      ip: getClientIp(request),
    });
    return Response.json(updated);
  } catch (e) {
    console.error("automations PATCH:", e);
    return Response.json({ error: "Error al actualizar" }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
    if (!isAdminRole(session.user.role)) return Response.json({ error: "Solo un administrador" }, { status: 403 });
    const { id } = await params;
    const autoId = parseInt(id, 10);
    if (isNaN(autoId)) return Response.json({ error: "ID inválido" }, { status: 400 });
    const existing = await prisma.orderAutomation.findUnique({ where: { id: autoId }, select: { name: true } });
    if (!existing) return Response.json({ error: "Automatización no encontrada" }, { status: 404 });
    await prisma.orderAutomation.delete({ where: { id: autoId } });
  void logChange(getDeviceId(), "DELETE", "orderautomation", autoId, { id: autoId });
    void logAudit({
      userId: parseInt(session.user.id, 10),
      userName: session.user.name,
      userRole: session.user.role,
      action: "delete",
      entity: "order_automation",
      entityId: autoId,
      description: `Automatización de pedidos eliminada: ${existing.name}`,
      ip: getClientIp(request),
    });
    return Response.json({ success: true });
  } catch (e) {
    console.error("automations DELETE:", e);
    return Response.json({ error: "Error al eliminar" }, { status: 500 });
  }
}
