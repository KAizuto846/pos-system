// Módulo único de escritura de stock (punto 1). Ninguna ruta escribe
// Product.stock ni ProductBatch.quantity directamente: todo pasa por aquí.
// Stock de producto = suma de StockMovement.delta; la columna es caché.

import { randomUUID } from "crypto";

export interface StockMovementInput {
  id?: string;
  productId: number;
  batchId?: number | null;
  delta: number; // unidad mínima (piezas), entero, distinto de 0
  reason: string;
  refType?: string | null;
  refId?: string | null;
  actorId?: number | null;
  deviceId?: string;
  idempotencyKey: string;
}

// Conversión caja ↔ pieza en un solo lugar.
export function toBaseUnits(quantity: number, unit: "PIECE" | "BOX", unitsPerBox: number): number {
  if (!Number.isInteger(quantity)) throw new Error("La cantidad debe ser entera");
  if (unit === "PIECE") return quantity;
  if (!Number.isInteger(unitsPerBox) || unitsPerBox <= 0) throw new Error("Piezas por caja inválidas");
  return quantity * unitsPerBox;
}

export function validateMovement(m: StockMovementInput): string | null {
  if (!Number.isInteger(m.productId) || m.productId <= 0) return "Producto inválido";
  if (!Number.isInteger(m.delta) || m.delta === 0) return "El movimiento debe ser un entero distinto de 0";
  if (!m.reason || !m.reason.trim()) return "El motivo es obligatorio";
  if (!m.idempotencyKey) return "Falta idempotencyKey";
  return null;
}

// Stock = suma de deltas. Usado por conciliación y tests.
export function stockFromMovements(movements: Pick<StockMovementInput, "delta">[]): number {
  return movements.reduce((s, m) => s + m.delta, 0);
}

export function newMovementId(): string {
  return randomUUID();
}

// Llamar dentro de prisma.$transaction. Idempotente: un idempotencyKey ya
// registrado no vuelve a aplicarse. Devuelve cuántos movimientos se aplicaron.
export async function applyStockMovements(
  tx: {
    stockMovement: {
      findMany: (a: unknown) => Promise<{ idempotencyKey: string }[]>;
      createMany: (a: unknown) => Promise<unknown>;
      aggregate: (a: unknown) => Promise<{ _sum: { delta: number | null } }>;
    };
    product: {
      update: (a: unknown) => Promise<unknown>;
    };
  },
  movements: StockMovementInput[]
): Promise<number> {
  for (const m of movements) {
    const err = validateMovement(m);
    if (err) throw new Error(err);
  }
  const keys = movements.map((m) => m.idempotencyKey);
  const existing = await tx.stockMovement.findMany({
    where: { idempotencyKey: { in: keys } },
    select: { idempotencyKey: true },
  });
  const seen = new Set(existing.map((e) => e.idempotencyKey));
  const fresh = movements.filter((m) => !seen.has(m.idempotencyKey));
  if (fresh.length === 0) return 0;

  await tx.stockMovement.createMany({
    data: fresh.map((m) => ({
      id: m.id ?? newMovementId(),
      productId: m.productId,
      batchId: m.batchId ?? null,
      delta: m.delta,
      reason: m.reason.trim(),
      refType: m.refType ?? null,
      refId: m.refId ?? null,
      actorId: m.actorId ?? null,
      deviceId: m.deviceId ?? "",
      idempotencyKey: m.idempotencyKey,
    })),
  });

  // Caché: incrementa el stock por la suma de deltas nuevos. NO recalcula desde
  // el histórico: rutas que aún escriben stock directo (ajustes, lotes,
  // importación) seguirían siendo válidas y no se perderían al venderse algo.
  const byProduct = new Map<number, number>();
  for (const m of fresh) byProduct.set(m.productId, (byProduct.get(m.productId) ?? 0) + m.delta);
  for (const [productId, sum] of byProduct) {
    await tx.product.update({
      where: { id: productId },
      data: { stock: { increment: sum } },
    });
  }
  return fresh.length;
}
