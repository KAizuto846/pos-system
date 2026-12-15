import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { logChange } from "@/lib/sync-engine";
import { getDeviceId } from "@/lib/sync-utils";
import { logAudit, getClientIp } from "@/lib/audit";
import { broadcast } from "@/lib/broadcast";
import { isAdminRole } from "@/lib/roles";

// PATCH /api/products/bulk — cambios en lote sobre productos seleccionados
// (DISENO-MEJORAS-13 §11.3): departamento, proveedor y/o precio por porcentaje.
// Con dryRun devuelve la vista previa con el margen resultante sin tocar nada.
export async function PATCH(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    if (!isAdminRole(session.user.role)) {
      return Response.json({ error: "Solo un administrador puede hacer cambios en lote" }, { status: 403 });
    }

    let body: {
      ids?: unknown;
      set?: { departmentId?: unknown; supplierId?: unknown };
      pricePercent?: unknown;
      dryRun?: unknown;
      allowBelowCost?: unknown;
    } = {};
    try {
      body = await request.json();
    } catch {
      return Response.json({ error: "Cuerpo inválido" }, { status: 400 });
    }

    const ids = Array.isArray(body.ids) ? body.ids.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0) : [];
    if (ids.length === 0) return Response.json({ error: "Elige al menos un producto" }, { status: 400 });
    if (ids.length > 500) return Response.json({ error: "Máximo 500 productos por lote" }, { status: 400 });

    const set: { departmentId?: number | null; supplierId?: number | null } = {};
    if (body.set && "departmentId" in body.set) {
      const v = body.set.departmentId;
      set.departmentId = v === null || v === "" ? null : Number(v);
      if (set.departmentId !== null && !Number.isInteger(set.departmentId)) {
        return Response.json({ error: "Departamento inválido" }, { status: 400 });
      }
    }
    if (body.set && "supplierId" in body.set) {
      const v = body.set.supplierId;
      set.supplierId = v === null || v === "" ? null : Number(v);
      if (set.supplierId !== null && !Number.isInteger(set.supplierId)) {
        return Response.json({ error: "Proveedor inválido" }, { status: 400 });
      }
    }

    let pricePercent: number | null = null;
    if (body.pricePercent !== undefined && body.pricePercent !== null && body.pricePercent !== "") {
      pricePercent = Number(body.pricePercent);
      if (!Number.isFinite(pricePercent) || pricePercent === 0) {
        return Response.json({ error: "El cambio de precio debe ser un porcentaje distinto de 0" }, { status: 400 });
      }
      if (Math.abs(pricePercent) > 100) {
        return Response.json({ error: "El cambio de precio no puede pasar de ±100 %" }, { status: 400 });
      }
    }

    if (Object.keys(set).length === 0 && pricePercent === null) {
      return Response.json({ error: "No indicaste qué cambiar" }, { status: 400 });
    }

    const products = await prisma.product.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, price: true, cost: true, departmentId: true, supplierId: true },
    });
    if (products.length === 0) return Response.json({ error: "Productos no encontrados" }, { status: 404 });

    const preview = products.map((p) => {
      const newPrice = pricePercent === null ? p.price : Math.round(p.price * (1 + pricePercent / 100) * 100) / 100;
      const marginPct = newPrice > 0 ? Math.round(((newPrice - p.cost) / newPrice) * 1000) / 10 : null;
      return {
        id: p.id,
        name: p.name,
        price: p.price,
        newPrice,
        cost: p.cost,
        marginPct,
        belowCost: newPrice < p.cost,
      };
    });

    const belowCost = preview.filter((p) => p.belowCost);
    if (pricePercent !== null && belowCost.length > 0 && body.allowBelowCost !== true) {
      return Response.json(
        {
          error: `Con ese cambio ${belowCost.length} producto(s) quedarían por debajo del costo: ${belowCost
            .slice(0, 5)
            .map((p) => `${p.name} (${p.newPrice} < ${p.cost})`)
            .join(", ")}${belowCost.length > 5 ? "…" : ""}`,
          belowCost: belowCost.map((p) => ({ id: p.id, name: p.name, newPrice: p.newPrice, cost: p.cost })),
        },
        { status: 400 }
      );
    }

    if (body.dryRun === true) {
      return Response.json({ dryRun: true, count: preview.length, preview });
    }

    const userId = parseInt(session.user.id, 10);
    const deviceId = getDeviceId();
    let updated = 0;
    await prisma.$transaction(async (tx) => {
      for (const p of preview) {
        const data: { departmentId?: number | null; supplierId?: number | null; price?: number } = { ...set };
        if (pricePercent !== null) data.price = p.newPrice;
        await tx.product.update({ where: { id: p.id }, data });
        updated++;
      }
    });

    for (const p of preview) {
      const changes: Record<string, unknown> = {};
      if ("departmentId" in set) changes.departmentId = set.departmentId;
      if ("supplierId" in set) changes.supplierId = set.supplierId;
      if (pricePercent !== null) changes.price = p.newPrice;
      void logChange(deviceId, "UPDATE", "product", p.id, changes);
      broadcast("product:update", { id: p.id });
    }

    await logAudit({
      userId,
      userName: session.user.name,
      userRole: session.user.role,
      action: "update",
      entity: "product",
      entityId: 0,
      description: `Cambio en lote de ${updated} producto(s): ${[
        ...(pricePercent !== null ? [`precio ${pricePercent > 0 ? "+" : ""}${pricePercent} %`] : []),
        ...("departmentId" in set ? ["departamento"] : []),
        ...("supplierId" in set ? ["proveedor"] : []),
      ].join(", ")}`,
      details: { ids: preview.map((p) => p.id), pricePercent, set },
      ip: getClientIp(request),
    });

    return Response.json({ success: true, updated, preview });
  } catch (error) {
    console.error("Error bulk-updating products:", error);
    return Response.json({ error: "Error al actualizar en lote" }, { status: 500 });
  }
}
