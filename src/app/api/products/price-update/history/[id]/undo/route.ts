import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isAdminRole } from "@/lib/roles";
import { logAudit, getClientIp } from "@/lib/audit";
import { logChangesBulk } from "@/lib/sync-engine";
import { getDeviceId } from "@/lib/sync-utils";
import { broadcast } from "@/lib/broadcast";
import { planPriceUndo, type PriceUndoItem } from "@/lib/price-update";

// POST /api/products/price-update/history/[id]/undo — deshace una subida
// masiva de precio público (solo ADMIN).
//
// Reglas (a prueba de errores):
//  - Solo se revierten los productos cuyo precio sigue siendo EXACTAMENTE el
//    que dejó la subida (tolerancia de centavos por coma flotante).
//  - Los que ya estaban en el precio anterior no se tocan (se cuentan).
//  - Los que cambiaron de precio después de la subida se reportan como
//    conflicto y NO se sobrescriben.
//  - El lote se marca como deshecho aunque queden conflictos, salvo que no se
//    haya podido revertir NADA y haya conflictos (409, se puede revisar).
export const dynamic = "force-dynamic";

function parseItems(raw: string): PriceUndoItem[] {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: PriceUndoItem[] = [];
    for (const it of parsed) {
      if (!it || typeof it !== "object") continue;
      const id = Number((it as { id?: unknown }).id);
      const oldPrice = Number((it as { oldPrice?: unknown }).oldPrice);
      const newPrice = Number((it as { newPrice?: unknown }).newPrice);
      if (!Number.isInteger(id) || id <= 0 || !Number.isFinite(oldPrice) || !Number.isFinite(newPrice)) continue;
      out.push({
        id,
        name: typeof (it as { name?: unknown }).name === "string" ? ((it as { name: string }).name) : `#${id}`,
        oldPrice,
        newPrice,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    if (!isAdminRole(session.user.role)) {
      return Response.json({ error: "Solo un administrador puede deshacer una subida de precios" }, { status: 403 });
    }

    const { id } = await params;
    const batchId = Number(id);
    if (!Number.isInteger(batchId) || batchId <= 0) {
      return Response.json({ error: "Lote inválido" }, { status: 400 });
    }

    const batch = await prisma.priceUpdateBatch.findUnique({ where: { id: batchId } });
    if (!batch) return Response.json({ error: "Lote no encontrado" }, { status: 404 });
    if (batch.undoneAt) {
      return Response.json(
        { error: `Esta subida ya fue deshecha el ${batch.undoneAt.toISOString().slice(0, 10)}`, code: "ALREADY_UNDONE" },
        { status: 409 }
      );
    }

    const items = parseItems(batch.items);
    if (items.length === 0) {
      return Response.json({ error: "El lote no tiene productos para revertir" }, { status: 400 });
    }

    const ids = items.map((i) => i.id);

    const result = await prisma.$transaction(
      async (tx) => {
        const currentRows = await tx.product.findMany({
          where: { id: { in: ids } },
          select: { id: true, price: true },
        });
        const current: Record<number, number> = {};
        for (const row of currentRows) current[row.id] = row.price;
        const plan = planPriceUndo(items, current);

        if (plan.revert.length === 0 && plan.conflicts.length > 0) {
          return { blocked: true as const, plan };
        }

        // Agrupar por precio anterior para pocos UPDATE ... WHERE id IN (...)
        const groups = new Map<number, number[]>();
        for (const it of plan.revert) {
          const list = groups.get(it.oldPrice);
          if (list) list.push(it.id);
          else groups.set(it.oldPrice, [it.id]);
        }
        for (const [price, groupIds] of groups) {
          await tx.product.updateMany({ where: { id: { in: groupIds } }, data: { price } });
        }

        await tx.priceUpdateBatch.update({
          where: { id: batchId },
          data: { undoneAt: new Date(), undoneBy: session.user.name ?? "" },
        });

        return { blocked: false as const, plan };
      },
      { timeout: 120_000, maxWait: 15_000 }
    );

    if (result.blocked) {
      const conflicts = result.plan.conflicts.slice(0, 25);
      return Response.json(
        {
          error: `No se puede deshacer: ${result.plan.conflicts.length} producto(s) cambiaron de precio después de esa subida.`,
          code: "UNDO_CONFLICTS",
          conflicts,
          conflictsCount: result.plan.conflicts.length,
        },
        { status: 409 }
      );
    }

    const plan = result.plan;
    const reverted = plan.revert;

    if (reverted.length > 0) {
      await logChangesBulk(
        getDeviceId(),
        "UPDATE",
        "product",
        reverted.map((it) => ({ entityId: it.id, data: { price: it.oldPrice } }))
      );
      broadcast("product:update", {
        bulk: true,
        undo: true,
        count: reverted.length,
        sampleIds: reverted.slice(0, 20).map((it) => it.id),
      });
    }

    await logAudit({
      userId: parseInt(session.user.id, 10),
      userName: session.user.name,
      userRole: session.user.role,
      action: "update",
      entity: "product",
      entityId: 0,
      description: `Deshacer subida masiva de precios (lote #${batchId}, fórmula "${batch.formula}"): ${reverted.length} producto(s) revertidos`,
      details: {
        batchId,
        formula: batch.formula,
        reverted: reverted.length,
        alreadyOld: plan.alreadyOld,
        missing: plan.missing,
        conflicts: plan.conflicts.slice(0, 50).map((c) => ({
          id: c.id,
          name: c.name,
          currentPrice: c.currentPrice,
          oldPrice: c.oldPrice,
          newPrice: c.newPrice,
        })),
      },
      ip: getClientIp(request),
    });

    return Response.json({
      success: true,
      batchId,
      reverted: reverted.length,
      alreadyOld: plan.alreadyOld,
      missing: plan.missing,
      conflictsCount: plan.conflicts.length,
      conflicts: plan.conflicts.slice(0, 25),
    });
  } catch (error) {
    console.error("Error undoing price update batch:", error);
    return Response.json({ error: "No se pudo deshacer la subida de precios" }, { status: 500 });
  }
}
