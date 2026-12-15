import { auth } from "@/lib/auth";
import { isAdminRole } from "@/lib/roles";
import { getPromotionSuggestions } from "@/lib/promo-data";
import { suggestForProduct } from "@/lib/promo-engine";
import { prisma } from "@/lib/db";

// GET /api/promotions/suggestions — propuestas del motor (§8.4), ADMIN.
//   ?productId=12&discountPct=20  → opción manual del administrador.
// No ejecuta nada: solo describe qué promoción tendría sentido y con qué cifras.
export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
  if (!isAdminRole(session.user.role)) return Response.json({ error: "Solo un administrador" }, { status: 403 });

  const url = new URL(request.url);
  const productId = Number(url.searchParams.get("productId") || 0);
  const discountPct = Number(url.searchParams.get("discountPct") || 0);

  try {
    if (productId > 0 && discountPct > 0) {
      const p = await prisma.product.findUnique({ where: { id: productId }, select: { id: true, name: true, stock: true, cost: true, price: true } });
      if (!p) return Response.json({ error: "Producto no encontrado" }, { status: 404 });
      const now = new Date();
      const since = new Date(now.getTime() - 30 * 86_400_000);
      const sold = await prisma.saleItem.aggregate({ where: { productId, sale: { createdAt: { gte: since } } }, _sum: { quantity: true } });
      const suggestion = suggestForProduct(
        { productId: p.id, name: p.name, stock: p.stock, cost: p.cost, price: p.price, avgDailySales: (sold._sum.quantity ?? 0) / 30 },
        discountPct
      );
      return Response.json({ suggestion });
    }

    const result = await getPromotionSuggestions();
    return Response.json(result);
  } catch (e) {
    console.error("promo suggestions:", e);
    return Response.json({ error: "Error al calcular las propuestas" }, { status: 500 });
  }
}
