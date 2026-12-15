import { auth } from "@/lib/auth";
import { isHelperRole, helperForbidden } from "@/lib/roles";
import { prisma } from "@/lib/db";

// Inventario de referencias de un producto (DISENO-MEJORAS-13 §1.2).
// Antes de un borrado físico el endpoint responde cuántas filas dependen del
// producto; el borrado solo procede si todas son cero. También alimenta el
// diálogo de retiro ("este producto tiene 412 ventas: se conserva el historial").
export async function GET(
  _request: Request,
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

    const product = await prisma.product.findUnique({
      where: { id: productId },
      select: {
        id: true,
        name: true,
        active: true,
        retiredAt: true,
        retireReason: true,
        retireNote: true,
        archived: true,
        pieceChildren: { select: { id: true, name: true } },
      },
    });
    if (!product) {
      return Response.json({ error: "Producto no encontrado" }, { status: 404 });
    }

    const [sales, orderItems, refunds, stockAlerts, stockMovements, batches, wishlistItems, orderPendingItems] =
      await Promise.all([
        prisma.saleItem.count({ where: { productId } }),
        prisma.supplierOrderItem.count({ where: { productId } }),
        prisma.refund.count({ where: { productId } }),
        prisma.stockAlert.count({ where: { productId } }),
        prisma.stockMovement.count({ where: { productId } }),
        prisma.productBatch.count({ where: { productId } }),
        prisma.customerWishlistItem.count({ where: { productId } }),
        prisma.supplierOrderItem.count({
          where: { productId, supplierOrder: { status: "pending" } },
        }),
      ]);

    const counts = {
      sales,
      orderItems,
      refunds,
      stockAlerts,
      stockMovements,
      batches,
      wishlistItems,
      orderPendingItems,
      pieces: product.pieceChildren.length,
    };
    const total = Object.values(counts).reduce((a, b) => a + b, 0);

    return Response.json({
      product: {
        id: product.id,
        name: product.name,
        active: product.active,
        retired: product.active === false && product.retiredAt !== null,
        retiredAt: product.retiredAt,
        retireReason: product.retireReason,
        retireNote: product.retireNote,
        archived: product.archived,
        pieceChildren: product.pieceChildren,
      },
      counts,
      total,
      canDeletePhysically: total === 0,
    });
  } catch (error) {
    console.error("Error reading product references:", error);
    return Response.json({ error: "Error al consultar referencias" }, { status: 500 });
  }
}
