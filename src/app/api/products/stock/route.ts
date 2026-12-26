import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";

// GET /api/products/stock?ids=1,2,3
// Stock actual (y nombre/estado) de hasta 100 productos, para que el POS
// valide existencias al cobrar sin depender del stock congelado en el carrito.
export async function GET(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    const { searchParams } = new URL(request.url);
    const ids = (searchParams.get("ids") || "")
      .split(",")
      .map((x) => parseInt(x.trim(), 10))
      .filter((n) => Number.isFinite(n) && n > 0)
      .slice(0, 100);
    if (ids.length === 0) return Response.json({ products: [] });
    const products = await prisma.product.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, stock: true, active: true },
    });
    return Response.json({ products });
  } catch (error) {
    console.error("Error GET products stock:", error);
    return Response.json({ error: "Error al obtener existencias" }, { status: 500 });
  }
}
