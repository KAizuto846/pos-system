import { auth } from "@/lib/auth";
import { initializePrisma, prisma } from "@/lib/db";
import { refundSchema } from "@/lib/validations";
import { broadcast } from "@/lib/broadcast";
import { logChange } from "@/lib/sync-engine";
import { applyStockMovements, newMovementId } from "@/lib/stock-movements";
import { getDeviceId } from "@/lib/sync-utils";
import { logAudit, getClientIp } from "@/lib/audit";
import type { Prisma } from "@prisma/client";

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }

    const body = await request.json();
    const parsed = refundSchema.safeParse(body);

    if (!parsed.success) {
      return Response.json(
        { error: "Datos inválidos", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const userId = parseInt(session.user.id, 10);

    await initializePrisma();
    // Estado del producto para la auditoría (se llena dentro de la transacción)
    let refundedProductName = `#${data.productId}`;
    let refundedProductStock: number | null = null;

    const refund = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      // Verify the sale exists
      const sale = await tx.sale.findUnique({
        where: { id: data.saleId },
        include: {
          items: {
            where: { productId: data.productId },
          },
        },
      });

      if (!sale) {
        throw new Error("Venta no encontrada");
      }

      // Verify the product was in the sale
      const saleItem = sale.items[0];
      if (!saleItem) {
        throw new Error("El producto no pertenece a esta venta");
      }

      const salePaymentMethodId = sale.paymentMethodId ?? null;
    const salePm = salePaymentMethodId
      ? await tx.paymentMethod.findUnique({ where: { id: salePaymentMethodId }, select: { affectsCash: true } })
      : null;
    const affectsCash = salePm?.affectsCash ?? true;

      // Calculate already refunded quantity using atomic SQL
      // This prevents race conditions between concurrent refunds
      const alreadyRefundedResult = await tx.$queryRaw<{ total: number }[]>`
        SELECT COALESCE(SUM(quantity), 0) as total
        FROM refunds
        WHERE sale_id = ${data.saleId} AND product_id = ${data.productId}
      `;

      const alreadyRefunded = Number(alreadyRefundedResult[0]?.total || 0);
      const availableToRefund = saleItem.quantity - alreadyRefunded;

      if (data.quantity > availableToRefund) {
        throw new Error(
          `Cantidad excede lo disponible para reembolso. Disponible: ${availableToRefund}, solicitado: ${data.quantity}`
        );
      }

      // Verify the product exists
      const product = await tx.product.findUnique({
        where: { id: data.productId },
      });

      if (!product) {
        throw new Error("Producto no encontrado");
      }
      refundedProductName = product.name;
      refundedProductStock = product.stock;

      // Create the refund record
      const newRefund = await tx.refund.create({
        data: {
          saleId: data.saleId,
          productId: data.productId,
          quantity: data.quantity,
          amount: data.amount,
          reason: data.reason,
          userId,
        },
        include: {
          product: {
            select: { id: true, name: true, price: true },
          },
          user: {
            select: { id: true, name: true },
          },
          sale: {
            select: { id: true, total: true },
          },
        },
      });

      // Restaurar stock vía libro de movimientos (ADR-0002: único escritor).
      await applyStockMovements(tx, [
        {
          id: newMovementId(),
          productId: data.productId,
          delta: data.quantity,
          reason: "DEVOLUCION",
          refType: "refund",
          refId: String(newRefund.id),
          actorId: userId,
          deviceId: getDeviceId(),
          idempotencyKey: `refund:${newRefund.id}:${data.productId}`,
        },
      ]);

      // Caja: solo si el método original afecta efectivo (D-07).
      let cashEntryPayload: Record<string, unknown> | null = null;
      if (affectsCash) {
        const ce = await tx.cashEntry.create({
          data: {
            type: "EXPENSE",
            category: "refund",
            amount: data.amount,
            description: `Reembolso Venta #${data.saleId} - ${product.name} x${data.quantity}`,
            saleId: data.saleId,
            paymentMethodId: salePaymentMethodId,
            userId,
          },
        });
        cashEntryPayload = {
          id: ce.id,
          type: ce.type,
          category: ce.category,
          amount: ce.amount,
          paymentMethodId: ce.paymentMethodId,
          userId: ce.userId,
        };
      }

      // Outbox en la misma transacción: el reembolso viaja con stock y caja.
      await logChange(
        getDeviceId(),
        "CREATE",
        "refund",
        newRefund.id,
        {
          id: newRefund.id,
          saleId: data.saleId,
          productId: data.productId,
          quantity: data.quantity,
          amount: data.amount,
          reason: data.reason,
          userId,
          stockDelta: data.quantity,
          cashEntry: cashEntryPayload,
        },
        { tx, eventId: `refund:${newRefund.id}` }
      );

      return newRefund;
    });

    broadcast("refund:create", { id: refund.id, saleId: refund.saleId });
    void logAudit({
      userId,
      userName: session.user.name,
      userRole: session.user.role,
      action: "create",
      entity: "refund",
      entityId: refund.id,
      description: `Reembolso #${refund.id} de la venta #${refund.saleId}`,
      details: {
        venta: refund.saleId,
        producto: refundedProductName,
        cantidad: refund.quantity,
        monto: refund.amount,
        motivo: refund.reason || null,
        stockAntesDeRestaurar: refundedProductStock,
      },
      after: { cantidad: refund.quantity, monto: refund.amount, motivo: refund.reason },
      ip: getClientIp(request),
    });
    return Response.json(refund, { status: 201 });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Error al procesar reembolso";
    console.error("Error creating refund:", error);

    if (
      message.includes("no encontrada") ||
      message.includes("no pertenece") ||
      message.includes("excede lo disponible") ||
      message.includes("no encontrado")
    ) {
      return Response.json({ error: message }, { status: 400 });
    }

    return Response.json({ error: "Error al procesar reembolso" }, { status: 500 });
  }
}

export async function GET(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const saleId = searchParams.get("saleId");
    const dateFrom = searchParams.get("dateFrom");
    const dateTo = searchParams.get("dateTo");

    const where: Record<string, unknown> = {};

    // Admin sees all, cashier sees only their own
    if (session.user.role !== "ADMIN") {
      where.userId = parseInt(session.user.id, 10);
    }

    if (saleId) {
      where.saleId = parseInt(saleId, 10);
    }

    const dateFilter: { gte?: Date; lte?: Date } = {};
    if (dateFrom) dateFilter.gte = new Date(dateFrom);
    if (dateTo) dateFilter.lte = new Date(dateTo + "T23:59:59.999Z");
    if (Object.keys(dateFilter).length > 0) {
      where.createdAt = dateFilter;
    }

    const refunds = await prisma.refund.findMany({
      where,
      include: {
        product: {
          select: { id: true, name: true, barcode: true },
        },
        user: {
          select: { id: true, name: true },
        },
        sale: {
          select: { id: true, total: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return Response.json(refunds);
  } catch (error) {
    console.error("Error listing refunds:", error);
    return Response.json({ error: "Error al obtener reembolsos" }, { status: 500 });
  }
}
