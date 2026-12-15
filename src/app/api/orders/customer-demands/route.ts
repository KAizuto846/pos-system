import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";

// GET /api/orders/customer-demands?supplierId=N — «clientes pidiendo» (§7.3.2):
// clientes con productos de la lista de deseos (últimos 90 días) que vende
// este proveedor. Informativo: el que arma el pedido decide si los suma.
export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });

  const url = new URL(request.url);
  const supplierId = Number(url.searchParams.get("supplierId") || 0);
  if (!supplierId) return Response.json({ error: "supplierId requerido" }, { status: 400 });

  const since = new Date(Date.now() - 90 * 86_400_000);
  const items = await prisma.customerWishlistItem.findMany({
    where: {
      createdAt: { gte: since },
      productId: { not: null },
      // El proveedor puede venir por la línea (product_lines) o por el campo
      // legacy products.supplier_id.
      OR: [{ product: { productLines: { some: { supplierId } } } }, { product: { supplierId } }],
    },
    select: {
      id: true,
      quantity: true,
      productId: true,
      name: true,
      createdAt: true,
      product: { select: { id: true, name: true, stock: true } },
      customer: { select: { id: true, name: true, phone: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 80,
  });

  const byCustomer = new Map<number, { customerId: number; name: string; phone: string; items: Array<{ wishlistId: number; productId: number; name: string; quantity: number; stock: number }> }>();
  for (const it of items) {
    const c = it.customer;
    if (!c) continue;
    const entry = byCustomer.get(c.id) ?? { customerId: c.id, name: c.name, phone: c.phone, items: [] };
    entry.items.push({
      wishlistId: it.id,
      productId: it.productId as number,
      name: it.product?.name || it.name,
      quantity: it.quantity ?? 1,
      stock: it.product?.stock ?? 0,
    });
    byCustomer.set(c.id, entry);
  }

  return Response.json({ customers: [...byCustomer.values()] });
}
