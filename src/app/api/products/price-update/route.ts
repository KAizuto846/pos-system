import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isAdminRole } from "@/lib/roles";
import { logAudit, getClientIp } from "@/lib/audit";
import { logChangesBulk } from "@/lib/sync-engine";
import { getDeviceId } from "@/lib/sync-utils";
import { broadcast } from "@/lib/broadcast";
import {
  computePricePlan,
  sanitizeIds,
  type PriceProductRow,
  type PriceUpdateInput,
} from "@/lib/price-update";

// POST /api/products/price-update — subida masiva de precio público.
//
// Body: { formula, roundCeil?, criteria?, ids?, skipNoCost?, allowBelowCost?, dryRun?, expected? }
//   - criteria: condiciones combinables (AND); una de ellas es el margen de
//     ganancia (marginMin/marginMax).
//   - ids: selección manual; se une (OR) al resultado de los criterios.
//   - dryRun: devuelve la vista previa sin tocar la BD.
//   - expected: { count, checksum } de la vista previa; si el plan cambió
//     (precio/costo/conjunto) entre medio se responde 409 STALE_PREVIEW.
export const dynamic = "force-dynamic";

const MAX_MANUAL_IDS = 5000;
const MAX_TARGETS = 10000;
const SAMPLE_LIMIT = 200;
const ERROR_SAMPLE_LIMIT = 25;

type PlanBody = Partial<PriceUpdateInput> & {
  dryRun?: unknown;
  expected?: unknown;
  allowBelowCost?: unknown;
};

async function loadProducts(): Promise<PriceProductRow[]> {
  const rows = await prisma.product.findMany({
    select: {
      id: true,
      name: true,
      barcode: true,
      price: true,
      cost: true,
      stock: true,
      active: true,
      departmentId: true,
      supplierId: true,
      productLines: { select: { supplierId: true } },
    },
  });
  return rows.map(({ productLines, ...rest }) => ({
    ...rest,
    supplierIds: productLines.map((l) => l.supplierId),
  }));
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    if (!isAdminRole(session.user.role)) {
      return Response.json(
        { error: "Solo un administrador puede hacer la subida masiva de precios" },
        { status: 403 }
      );
    }

    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return Response.json({ error: "Cuerpo inválido" }, { status: 400 });
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return Response.json({ error: "Cuerpo inválido" }, { status: 400 });
    }
    const body = raw as PlanBody;

    const formula = typeof body.formula === "string" ? body.formula : "";
    const roundCeil = body.roundCeil === true;
    const skipNoCost = body.skipNoCost !== false;
    const allowBelowCost = body.allowBelowCost === true;
    const dryRun = body.dryRun === true;
    const ids = sanitizeIds(body.ids);
    if (ids.length > MAX_MANUAL_IDS) {
      return Response.json(
        { error: `Máximo ${MAX_MANUAL_IDS} productos por selección manual` },
        { status: 400 }
      );
    }

    const products = await loadProducts();
    const plan = computePricePlan(products, {
      formula,
      roundCeil,
      criteria: body.criteria,
      ids,
      skipNoCost,
      allowBelowCost,
    });

    const baseResponse = {
      formulaValid: plan.formulaValid,
      formulaError: plan.formulaError,
      criteriaErrors: plan.criteriaErrors,
      criteriaActive: plan.criteriaActive,
      counts: {
        byCriteria: plan.byCriteria,
        bySelection: plan.bySelection,
        targets: plan.targets,
        omittedNoCost: plan.omittedNoCost,
        changed: plan.changedCount,
        unchanged: plan.unchangedCount,
        errors: plan.errors.length,
        belowCost: plan.belowCost.length,
        bigJump: plan.bigJumpCount,
      },
      targetSample: plan.targetSample,
      sample: plan.changes.slice(0, SAMPLE_LIMIT),
      errors: plan.errors.slice(0, ERROR_SAMPLE_LIMIT),
      belowCostSample: plan.belowCost.slice(0, ERROR_SAMPLE_LIMIT),
      stats: plan.stats,
      checksum: plan.checksum,
      canApply: plan.canApply,
      blockReasons: plan.blockReasons,
    };

    if (dryRun) {
      return Response.json({ dryRun: true, ...baseResponse });
    }

    // ---- Aplicación real: validaciones bloqueantes antes de tocar nada ----
    if (!plan.formulaValid) {
      return Response.json(
        { error: plan.formulaError ?? "La fórmula no es válida", code: "INVALID_FORMULA" },
        { status: 400 }
      );
    }
    if (plan.criteriaErrors.length > 0) {
      return Response.json(
        { error: plan.criteriaErrors[0], code: "INVALID_CRITERIA", criteriaErrors: plan.criteriaErrors },
        { status: 400 }
      );
    }
    if (plan.errors.length > 0) {
      return Response.json(
        {
          error: `No se puede aplicar: ${plan.errors.length} producto(s) no se pueden calcular con esa fórmula. Ej.: ${plan.errors[0].name} (${plan.errors[0].message}).`,
          code: "INVALID_TARGETS",
          errors: plan.errors.slice(0, ERROR_SAMPLE_LIMIT),
        },
        { status: 400 }
      );
    }
    if (plan.belowCost.length > 0 && !allowBelowCost) {
      return Response.json(
        {
          error: `Con esa fórmula ${plan.belowCost.length} producto(s) quedarían por debajo de su costo. Ej.: ${plan.belowCost
            .slice(0, 3)
            .map((p) => `${p.name} ($${p.newPrice} < $${p.cost})`)
            .join(", ")}. Ajusta la fórmula o marca la confirmación de bajo costo.`,
          code: "BELOW_COST",
          belowCost: plan.belowCost.slice(0, ERROR_SAMPLE_LIMIT),
        },
        { status: 400 }
      );
    }
    if (plan.targets > MAX_TARGETS) {
      return Response.json(
        { error: `Máximo ${MAX_TARGETS} productos por subida` },
        { status: 400 }
      );
    }
    // El cliente debe enviar el checksum de la vista previa: si entre la
    // previsualización y la aplicación cambió algún precio/costo o el conjunto
    // de productos, se rechaza para no escribir sobre datos que no vio.
    const expected = body.expected as { count?: unknown; checksum?: unknown } | undefined;
    if (
      !expected ||
      typeof expected !== "object" ||
      typeof expected.checksum !== "string" ||
      Number(expected.count) !== plan.targets ||
      expected.checksum !== plan.checksum
    ) {
      return Response.json(
        {
          error: "Los productos o los precios cambiaron desde la vista previa. Actualiza la vista previa y vuelve a intentar.",
          code: "STALE_PREVIEW",
          expected: { count: plan.targets, checksum: plan.checksum },
        },
        { status: 409 }
      );
    }

    if (!plan.canApply) {
      return Response.json(
        { error: plan.blockReasons[0] ?? "No se puede aplicar", code: "BLOCKED", blockReasons: plan.blockReasons },
        { status: 400 }
      );
    }

    const changed = plan.changes.filter((c) => c.newPrice !== c.oldPrice);
    if (changed.length === 0) {
      return Response.json(
        { error: "La fórmula no cambia el precio de ningún producto", code: "NO_CHANGES" },
        { status: 400 }
      );
    }

    // Agrupar por precio nuevo: pocos UPDATE ... WHERE id IN (...).
    const groups = new Map<number, number[]>();
    for (const c of changed) {
      const list = groups.get(c.newPrice);
      if (list) list.push(c.id);
      else groups.set(c.newPrice, [c.id]);
    }

    // Lote guardado en la misma transacción: si algo falla no queda historial huérfano.
    const batch = await prisma.$transaction(
      async (tx) => {
        for (const [price, groupIds] of groups) {
          await tx.product.updateMany({
            where: { id: { in: groupIds } },
            data: { price },
          });
        }
        return tx.priceUpdateBatch.create({
          data: {
            userId: Number.isInteger(parseInt(session.user.id, 10)) ? parseInt(session.user.id, 10) : null,
            userName: session.user.name ?? "",
            formula: formula.trim(),
            roundCeil,
            criteria: JSON.stringify(plan.criteria),
            criteriaCount: plan.byCriteria,
            selectionCount: plan.bySelection,
            updatedCount: changed.length,
            totalBefore: plan.stats.totalBefore,
            totalAfter: plan.stats.totalAfter,
            checksum: plan.checksum,
            items: JSON.stringify(
              changed.map((c) => ({
                id: c.id,
                name: c.name,
                barcode: c.barcode,
                cost: c.cost,
                oldPrice: c.oldPrice,
                newPrice: c.newPrice,
              }))
            ),
          },
          select: { id: true },
        });
      },
      { timeout: 120_000, maxWait: 15_000 }
    );

    const deviceId = getDeviceId();
    await logChangesBulk(
      deviceId,
      "UPDATE",
      "product",
      changed.map((c) => ({ entityId: c.id, data: { price: c.newPrice } }))
    );

    // Un solo evento SSE (los oyentes invalidan su caché una vez, no 7000).
    broadcast("product:update", {
      bulk: true,
      count: changed.length,
      sampleIds: changed.slice(0, 20).map((c) => c.id),
    });

    await logAudit({
      userId: parseInt(session.user.id, 10),
      userName: session.user.name,
      userRole: session.user.role,
      action: "update",
      entity: "product",
      entityId: 0,
      description: `Subida masiva de precio público: ${changed.length} producto(s) con "${formula.trim()}"${
        roundCeil ? " (redondeo al entero mayor)" : ""
      } (lote #${batch.id})`,
      details: {
        formula: formula.trim(),
        roundCeil,
        skipNoCost,
        allowBelowCost,
        criteria: plan.criteria,
        manualIds: ids.slice(0, 200),
        targets: plan.targets,
        changed: changed.length,
        checksum: plan.checksum,
        batchId: batch.id,
        stats: plan.stats,
        sample: changed.slice(0, 50).map((c) => ({ id: c.id, name: c.name, oldPrice: c.oldPrice, newPrice: c.newPrice })),
      },
      ip: getClientIp(request),
    });

    return Response.json({
      success: true,
      updated: changed.length,
      targets: plan.targets,
      unchanged: plan.unchangedCount,
      batchId: batch.id,
      ...baseResponse,
    });
  } catch (error) {
    console.error("Error bulk price update:", error);
    return Response.json({ error: "Error al aplicar la subida de precios" }, { status: 500 });
  }
}
