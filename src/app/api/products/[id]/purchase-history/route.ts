import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

// GET /api/products/[id]/purchase-history — últimos pedidos recibidos de este
// producto: proveedor, fecha, cantidad recibida y costo.
export async function GET(
  request: Request,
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
    const url = new URL(request.url);
    const take = Math.min(50, Math.max(1, parseInt(url.searchParams.get("take") || "10", 10) || 10));

    const items = await prisma.supplierOrderItem.findMany({
      where: { productId, received: true },
      orderBy: { supplierOrder: { createdAt: "desc" } },
      take,
      select: {
        id: true,
        quantity: true,
        receivedQuantity: true,
        costPrice: true,
        isBox: true,
        unitsPerBox: true,
        supplierOrder: {
          select: {
            id: true,
            createdAt: true,
            supplier: { select: { name: true } },
          },
        },
      },
    });

    return Response.json({
      purchases: items.map((i) => ({
        orderId: i.supplierOrder.id,
        supplier: i.supplierOrder.supplier.name,
        at: i.supplierOrder.createdAt,
        ordered: i.quantity,
        received: i.receivedQuantity,
        costPrice: i.costPrice,
        isBox: i.isBox,
        unitsPerBox: i.unitsPerBox,
      })),
    });
  } catch (error) {
    console.error("Error reading purchase history:", error);
    return Response.json({ error: "Error al leer historial de compras" }, { status: 500 });
  }
}
