import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

// GET /api/products/[id]/movements?take=20 — últimos movimientos de stock del
// producto (libro append-only, DISENO-MEJORAS-13 §1.4).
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
    const take = Math.min(100, Math.max(1, parseInt(url.searchParams.get("take") || "20", 10) || 20));

    const movements = await prisma.stockMovement.findMany({
      where: { productId },
      orderBy: { createdAt: "desc" },
      take,
      select: {
        id: true,
        delta: true,
        reason: true,
        refType: true,
        refId: true,
        batchId: true,
        actorId: true,
        createdAt: true,
      },
    });

    const actorIds = [...new Set(movements.map((m) => m.actorId).filter((v): v is number => typeof v === "number"))];
    const users = actorIds.length
      ? await prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true } })
      : [];
    const nameById = new Map(users.map((u) => [u.id, u.name]));

    const totals = await prisma.stockMovement.aggregate({
      where: { productId },
      _sum: { delta: true },
      _count: { _all: true },
    });

    return Response.json({
      movements: movements.map((m) => ({
        id: m.id,
        delta: m.delta,
        reason: m.reason,
        refType: m.refType,
        refId: m.refId,
        batchId: m.batchId,
        at: m.createdAt,
        actorId: m.actorId,
        actorName: m.actorId != null ? nameById.get(m.actorId) ?? '' : '',
      })),
      total: totals._count._all,
      sum: totals._sum.delta ?? 0,
    });
  } catch (error) {
    console.error("Error reading stock movements:", error);
    return Response.json({ error: "Error al leer movimientos" }, { status: 500 });
  }
}
