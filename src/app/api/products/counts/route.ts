import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";

// GET /api/products/counts — contadores para los chips de filtro (§11).
export async function GET() {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });

  try {
    const [total, active, lowStock, outOfStock] = await Promise.all([
      prisma.product.count(),
      prisma.product.count({ where: { active: true } }),
      prisma.product.count({ where: { active: true, stock: { lte: prisma.product.fields.minStock } } }),
      prisma.product.count({ where: { active: true, stock: { lte: 0 } } }),
    ]);
    return Response.json({ total, active, inactive: total - active, lowStock, outOfStock });
  } catch (e) {
    console.error("[products/counts]", e instanceof Error ? e.message : e);
    return Response.json({ error: "No se pudieron contar los productos" }, { status: 500 });
  }
}
