import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isAdminRole } from "@/lib/roles";

// GET /api/products/price-update/history?limit=15 — historial de subidas
// masivas de precio público (solo ADMIN). No devuelve los items (pueden ser
// miles); el deshacer vive en POST /api/products/price-update/history/[id]/undo.
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    if (!isAdminRole(session.user.role)) {
      return Response.json({ error: "Solo un administrador puede ver el historial de precios" }, { status: 403 });
    }

    const url = new URL(request.url);
    const rawLimit = parseInt(url.searchParams.get("limit") || "15", 10);
    const limit = Math.min(50, Math.max(1, Number.isFinite(rawLimit) ? rawLimit : 15));

    const rows = await prisma.priceUpdateBatch.findMany({
      orderBy: { id: "desc" },
      take: limit,
      select: {
        id: true,
        createdAt: true,
        userName: true,
        formula: true,
        roundCeil: true,
        criteria: true,
        criteriaCount: true,
        selectionCount: true,
        updatedCount: true,
        totalBefore: true,
        totalAfter: true,
        undoneAt: true,
        undoneBy: true,
      },
    });

    const batches = rows.map((r) => {
      let criteria: unknown = {};
      try {
        criteria = JSON.parse(r.criteria);
      } catch {
        criteria = {};
      }
      return { ...r, criteria };
    });

    return Response.json({ batches });
  } catch (error) {
    console.error("Error listing price update history:", error);
    return Response.json({ error: "No se pudo cargar el historial" }, { status: 500 });
  }
}
