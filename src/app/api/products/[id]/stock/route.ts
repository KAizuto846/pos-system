import { auth } from "@/lib/auth";
import { isHelperRole, helperForbidden } from "@/lib/roles";
import { initializePrisma, prisma } from "@/lib/db";
import { broadcast } from "@/lib/broadcast";
import { logChange } from "@/lib/sync-engine";
import { getDeviceId } from "@/lib/sync-utils";
import { logAudit, getClientIp } from "@/lib/audit";
import { newMovementId } from "@/lib/stock-movements";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    if (isHelperRole(session.user.role)) {
      return helperForbidden("inventario");
    }

    const { id } = await params;
    const productId = parseInt(id, 10);

    if (isNaN(productId)) {
      return Response.json({ error: "ID inválido" }, { status: 400 });
    }

    const body = await request.json();
    const { quantity } = body;
    const withBatches = body?.withBatches === true;
    // Motivo obligatorio para el ajuste manual (§11.3): queda en el libro de
    // movimientos y es lo que después explica el «stock dudoso».
    const adjustReason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 60) : "";
    const adjustNote = typeof body?.note === "string" ? body.note.trim().slice(0, 200) : "";
    if (!adjustReason) {
    return Response.json(
    { error: "Indica el motivo del ajuste (conteo, merma, compra no registrada, caducidad…)" },
    { status: 400 }
    );
    }

    if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity === 0) {
      return Response.json(
        { error: "Cantidad inválida. Debe ser un número entero distinto de cero." },
        { status: 400 }
      );
    }

    await initializePrisma();
    const result = await prisma.$transaction(async (tx) => {
      const product = await tx.product.findUnique({
        where: { id: productId },
        include: { batches: true },
      });
      if (!product) return { error: "not_found" as const };

      const batchTotal = product.batches.reduce((s, b) => s + b.quantity, 0);
      let delta = quantity;
      let clamped = false;

      // "Dar de baja" con negativo: si se pide bajar más de lo que hay, se deja
      // en 0. Si hay piezas en lotes, por defecto se rechaza (dejaría lotes con
      // más piezas que el stock); con withBatches se descuentan los lotes
      // empezando por los que caducan antes.
      if (quantity < 0 && product.stock + quantity < batchTotal && withBatches) {
        let porDescontar = product.stock + quantity < 0 ? batchTotal : batchTotal - (product.stock + quantity);
        const ordenados = [...product.batches].sort((a, b) => {
          const fa = a.expiresAt ? new Date(a.expiresAt).getTime() : Number.MAX_SAFE_INTEGER;
          const fb = b.expiresAt ? new Date(b.expiresAt).getTime() : Number.MAX_SAFE_INTEGER;
          return fa - fb;
        });
        for (const lote of ordenados) {
          if (porDescontar <= 0) break;
          const quitar = Math.min(lote.quantity, porDescontar);
          if (quitar >= lote.quantity) {
            await tx.productBatch.delete({ where: { id: lote.id } });
          } else {
            await tx.productBatch.update({ where: { id: lote.id }, data: { quantity: lote.quantity - quitar } });
          }
          porDescontar -= quitar;
        }
      }

      if (quantity < 0 && product.stock + quantity < 0) {
        if (batchTotal > 0 && !withBatches) {
          return { error: "batch_limit" as const, batchTotal };
        }
        delta = -product.stock;
        clamped = true;
      }

      if (delta < 0 && product.stock + delta < batchTotal && !withBatches) {
        return { error: "batch_limit" as const, batchTotal };
      }

      const changed = delta < 0
        ? await tx.$executeRaw`
            UPDATE products SET stock = stock + ${delta}
            WHERE id = ${productId} AND stock >= ${-delta}
          `
        : await tx.$executeRaw`
            UPDATE products SET stock = stock + ${delta}
            WHERE id = ${productId}
          `;

      if (changed === 0) {
      return { error: "insufficient" as const };
      }

      // Libro append-only (§1.4): el ajuste manual queda registrado con su delta
      // real (después del recorte a 0). Se crea la fila directamente porque la
      // caché ya la movió el UPDATE condicional de arriba; applyStockMovements
      // volvería a sumar el delta.
      const movement = await tx.stockMovement.create({
        data: {
          id: newMovementId(),
          productId,
          delta,
          reason: adjustReason,
          refType: "adjust",
          actorId: parseInt(session.user.id, 10),
          deviceId: getDeviceId(),
          idempotencyKey: `adjust:${productId}:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`,
        },
      });
      // ADR-0001/0002: el ajuste viaja como movimiento idempotente, no como
      // sobrescritura LWW del stock del producto.
      await logChange(
        getDeviceId(),
        "CREATE",
        "stockmovement",
        productId,
        {
          id: movement.id,
          productId,
          delta,
          reason: adjustReason,
          refType: "adjust",
          actorId: parseInt(session.user.id, 10),
          deviceId: getDeviceId(),
          idempotencyKey: movement.idempotencyKey,
          createdAt: movement.createdAt.toISOString(),
        },
        { tx, eventId: `stockmovement:${movement.id}` }
      );
      // La nota libre va en el registro de auditoría (más abajo), no en el libro.

      const updated = await tx.product.findUnique({
        where: { id: productId },
        include: { department: true, supplier: true },
      });
      return { updated, clamped, delta };
    });

    if ("error" in result) {
      if (result.error === "not_found") {
        return Response.json({ error: "Producto no encontrado" }, { status: 404 });
      }
      if (result.error === "batch_limit") {
        return Response.json(
          { error: `Stock insuficiente: no puede quedar por debajo de las ${result.batchTotal} piezas asignadas a lotes.` },
          { status: 400 }
        );
      }

      return Response.json(
        { error: "Stock insuficiente. El stock no puede ser negativo." },
        { status: 400 }
      );
    }

    if (!result.updated) {
      return Response.json({ error: "Producto no encontrado" }, { status: 404 });
    }

 // Llegada directa de stock (sin pedido): aviso al cajero si alguien lo pidió.
 if (quantity > 0) {
 void import("@/lib/delivery-notice-wa").then(({ notifyWishlistArrivalsWithoutOrder }) => notifyWishlistArrivalsWithoutOrder(productId)).catch(() => undefined);
 }

    broadcast("product:stock", { id: productId, stock: result.updated.stock });
    const ajusteReal = typeof result.delta === "number" ? result.delta : quantity;
    void logAudit({
      userId: parseInt(session.user.id, 10),
      userName: session.user.name,
      userRole: session.user.role,
      action: "stock",
      entity: "product",
      entityId: productId,
      description: `Ajuste de stock: ${ajusteReal >= 0 ? '+' : ''}${ajusteReal} (${result.updated.name || '#' + productId})`,
      details: {
      cambios: { stock: { antes: result.updated.stock - ajusteReal, despues: result.updated.stock } },
      ajuste: ajusteReal,
      motivo: adjustReason,
      ...(adjustNote ? { nota: adjustNote } : {}),
      },
      before: { stock: result.updated.stock - ajusteReal },
      after: { stock: result.updated.stock },
      ip: getClientIp(request),
    });
    return Response.json({ ...result.updated, _clamped: result.clamped === true, _aplicado: ajusteReal });
  } catch (error) {
    console.error("Error adjusting stock:", error);
    return Response.json({ error: "Error al ajustar stock" }, { status: 500 });
  }
}
