// Retiro de productos con motivo (DISENO-MEJORAS-13 §1.2).
//
// Un producto retirado conserva la fila: las ventas, pedidos y reembolsos que
// lo referencian siguen siendo válidos y los tickets se pueden reimprimir. El
// retiro es la acción normal para un producto con historial; el borrado físico
// queda reservado a productos sin ninguna referencia.
import { prisma } from "@/lib/prisma";
import { broadcast } from "@/lib/broadcast";
import { logChange } from "@/lib/sync-engine";
import { getDeviceId } from "@/lib/sync-utils";
import { logAudit } from "@/lib/audit";

export const RETIRE_REASONS = ["unsold", "duplicate", "error", "discontinued", "other"] as const;
export type RetireReason = (typeof RETIRE_REASONS)[number];

export const RETIRE_REASON_LABELS: Record<RetireReason, string> = {
  unsold: "No se surte",
  duplicate: "Duplicado",
  error: "Error de captura",
  discontinued: "Descontinuado",
  other: "Otro",
};

export interface RetireActor {
  id: number;
  name: string;
  role: string;
  ip?: string;
}

export interface RetireOutcome {
  id: number;
  name: string;
  retired: boolean;
  alreadyRetired: boolean;
  children: { id: number; name: string }[];
  error?: string;
}

export function isValidRetireReason(value: unknown): value is RetireReason {
  return typeof value === "string" && (RETIRE_REASONS as readonly string[]).includes(value);
}

/**
 * Retira uno o varios productos. Reglas:
 * - Retirado = active=false y retiredAt != null; el código de barras se libera
 *   para que otro producto pueda tomarlo.
 * - Si es caja con piezas hijas, las hijas también se retiran (aviso).
 * - Al reactivar una caja NO se reactivan solas sus piezas.
 * - Nunca borra filas.
 */
export async function retireProducts(
  ids: number[],
  reason: RetireReason,
  note: string,
  actor: RetireActor
): Promise<RetireOutcome[]> {
  const uniqueIds = [...new Set(ids.filter((n) => Number.isInteger(n) && n > 0))];
  if (uniqueIds.length === 0) return [];

  const products = await prisma.product.findMany({
    where: { id: { in: uniqueIds } },
    include: { pieceChildren: { select: { id: true, name: true, active: true } } },
  });

  const now = new Date();
  const outcomes: RetireOutcome[] = [];

  for (const product of uniqueIds.map((id) => products.find((p) => p.id === id))) {
    if (!product) {
      outcomes.push({ id: 0, name: "", retired: false, alreadyRetired: false, children: [], error: "Producto no encontrado" });
      continue;
    }

    const alreadyRetired = product.active === false && product.retiredAt !== null;
    const children = product.pieceChildren;
    const targets: number[] = [product.id, ...children.map((c) => c.id)];

    if (!alreadyRetired) {
      await prisma.$transaction(
        targets.map((targetId) =>
          prisma.product.update({
            where: { id: targetId },
            data: {
              active: false,
              barcode: "",
              retiredAt: now,
              retiredBy: actor.id,
              retireReason: reason,
              retireNote: note,
            },
          })
        )
      );

      broadcast("product:update", { id: product.id });
      for (const t of targets) {
        void logChange(getDeviceId(), "UPDATE", "product", t, {
          active: false,
          retiredAt: now.toISOString(),
          retireReason: reason,
        });
      }

      await logAudit({
        userId: actor.id,
        userName: actor.name,
        userRole: actor.role,
        action: "retire",
        entity: "product",
        entityId: product.id,
        description: `Producto retirado (${RETIRE_REASON_LABELS[reason]}): ${product.name}`,
        details: {
          motivo: reason,
          nota: note,
          barcodeLiberado: product.barcode,
          piezasRetiradas: children.map((c) => c.name),
        },
        before: { active: product.active, barcode: product.barcode, retiredAt: product.retiredAt },
        after: { active: false, barcode: "", retiredAt: now.toISOString(), retireReason: reason, retireNote: note },
        ip: actor.ip || "",
      });
    }

    outcomes.push({
      id: product.id,
      name: product.name,
      retired: true,
      alreadyRetired,
      children: children.map((c) => ({ id: c.id, name: c.name })),
    });
  }

  return outcomes;
}

/** Reactiva un producto retirado (no reactiva solas a sus piezas hijas). */
export async function restoreProduct(id: number, actor: RetireActor): Promise<{ ok: boolean; error?: string }> {
  const product = await prisma.product.findUnique({ where: { id } });
  if (!product) return { ok: false, error: "Producto no encontrado" };
  if (product.active && product.retiredAt === null) return { ok: true };

  await prisma.product.update({
    where: { id },
    data: { active: true, retiredAt: null, retiredBy: null, retireReason: "", retireNote: "" },
  });
  broadcast("product:update", { id });
  void logChange(getDeviceId(), "UPDATE", "product", id, { active: true, retiredAt: null });
  await logAudit({
    userId: actor.id,
    userName: actor.name,
    userRole: actor.role,
    action: "update",
    entity: "product",
    entityId: id,
    description: `Producto reactivado: ${product.name}`,
    before: { active: product.active, retiredAt: product.retiredAt },
    after: { active: true, retiredAt: null },
    ip: actor.ip || "",
  });
  return { ok: true };
}
