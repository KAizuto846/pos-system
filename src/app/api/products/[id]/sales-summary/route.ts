import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

// GET /api/products/[id]/sales-summary — cuánto se vende este producto
// (30/90 días), última venta y reembolsos. Insumo de la vista de movimientos
// y del análisis de inventario (DISENO-MEJORAS-13 §1.4 / §11.3).
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }

    const { id } = await params;
    const productId = parseInt(id, 10);
    if (isNaN(productId)) {
      return Response.json({ error: "ID inválido" }, { status: 400 });
    }

    const now = Date.now();
    const since30 = new Date(now - 30 * 86_400_000);
    const since90 = new Date(now - 90 * 86_400_000);

    const [s30, s90, last, refunds90] = await Promise.all([
      prisma.saleItem.aggregate({
        where: { productId, sale: { createdAt: { gte: since30 } } },
        _sum: { quantity: true },
      }),
      prisma.saleItem.aggregate({
        where: { productId, sale: { createdAt: { gte: since90 } } },
        _sum: { quantity: true },
      }),
      prisma.saleItem.findFirst({
        where: { productId },
        orderBy: { sale: { createdAt: "desc" } },
        select: { sale: { select: { createdAt: true } } },
      }),
      prisma.refund.aggregate({
        where: { productId, createdAt: { gte: since90 } },
        _sum: { quantity: true, amount: true },
      }),
    ]);

    return Response.json({
      productId,
      sold30: s30._sum.quantity ?? 0,
      sold90: s90._sum.quantity ?? 0,
      net90: (s90._sum.quantity ?? 0) - (refunds90._sum.quantity ?? 0),
      refunded90: refunds90._sum.quantity ?? 0,
      refundedAmount90: refunds90._sum.amount ?? 0,
      lastSaleAt: last?.sale.createdAt ?? null,
    });
  } catch (error) {
    console.error("Error reading product sales summary:", error);
    return Response.json({ error: "Error al leer el resumen de ventas" }, { status: 500 });
  }
}
