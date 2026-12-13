import { describe, it, expect } from "vitest";
import fc from "fast-check";
import {
  applyStockMovements,
  stockFromMovements,
  toBaseUnits,
  validateMovement,
  type StockMovementInput,
} from "./stock-movements";

// tx en memoria que imita la superficie de Prisma usada por applyStockMovements.
function fakeTx() {
  const rows: { idempotencyKey: string; productId: number; delta: number }[] = [];
  const products = new Map<number, number>();
  const tx = {
    rows,
    products,
    stockMovement: {
      findMany: async ({ where }: { where: { idempotencyKey: { in: string[] } } }) =>
        rows.filter((r) => where.idempotencyKey.in.includes(r.idempotencyKey)).map((r) => ({ idempotencyKey: r.idempotencyKey })),
      createMany: async ({ data }: { data: { idempotencyKey: string; productId: number; delta: number }[] }) => {
        for (const d of data) rows.push({ idempotencyKey: d.idempotencyKey, productId: d.productId, delta: d.delta });
      },
      aggregate: async ({ where }: { where: { productId: number } }) => ({
        _sum: { delta: rows.filter((r) => r.productId === where.productId).reduce((s, r) => s + r.delta, 0) },
      }),
    },
    product: {
      update: async ({ where, data }: { where: { id: number }; data: { stock: number | { increment: number } } }) => {
        const cur = products.get(where.id) ?? 0;
        const next = typeof data.stock === "number" ? data.stock : cur + data.stock.increment;
        products.set(where.id, next);
      },
    },
    productBatch: { update: async () => ({}) },
  };
  return tx;
}

const mv = (over: Partial<StockMovementInput> & { idempotencyKey: string }): StockMovementInput => ({
  productId: 1,
  delta: 1,
  reason: "VENTA",
  ...over,
});

describe("toBaseUnits (caja ↔ pieza)", () => {
  it("convierte cajas a piezas", () => {
    expect(toBaseUnits(3, "BOX", 12)).toBe(36);
    expect(toBaseUnits(5, "PIECE", 12)).toBe(5);
  });
  it("rechaza cantidades no enteras o cajas sin tamaño", () => {
    expect(() => toBaseUnits(1.5, "PIECE", 1)).toThrow();
    expect(() => toBaseUnits(1, "BOX", 0)).toThrow();
  });
});

describe("validateMovement", () => {
  it("rechaza delta 0, motivo vacío y falta de idempotencyKey", () => {
    expect(validateMovement(mv({ idempotencyKey: "a", delta: 0 }))).not.toBeNull();
    expect(validateMovement(mv({ idempotencyKey: "a", reason: "  " }))).not.toBeNull();
    expect(validateMovement(mv({ idempotencyKey: "" }))).not.toBeNull();
  });
  it("acepta un movimiento válido", () => {
    expect(validateMovement(mv({ idempotencyKey: "a" }))).toBeNull();
  });
});

describe("applyStockMovements", () => {
  it("el stock en caché es la suma de movimientos", async () => {
    const tx = fakeTx();
    await applyStockMovements(tx as never, [
      mv({ idempotencyKey: "r1", delta: 10, reason: "RECEPCION" }),
      mv({ idempotencyKey: "v1", delta: -3 }),
    ]);
    expect(tx.products.get(1)).toBe(7);
  });

  it("no pierde stock previo sin movimientos (caché incremental)", async () => {
    const tx = fakeTx();
    tx.products.set(1, 50); // stock existente sin movimientos
    await applyStockMovements(tx as never, [mv({ idempotencyKey: "v1", delta: -2 })]);
    expect(tx.products.get(1)).toBe(48);
  });

  it("reintentar la misma idempotencyKey no duplica el stock", async () => {
    const tx = fakeTx();
    const m = mv({ idempotencyKey: "r1", delta: 10, reason: "RECEPCION" });
    await applyStockMovements(tx as never, [m]);
    const again = await applyStockMovements(tx as never, [m]);
    expect(again).toBe(0);
    expect(tx.products.get(1)).toBe(10);
  });

  it("invalida el lote completo si un movimiento es inválido", async () => {
    const tx = fakeTx();
    await expect(
      applyStockMovements(tx as never, [mv({ idempotencyKey: "ok", delta: 5 }), mv({ idempotencyKey: "bad", delta: 0 })])
    ).rejects.toThrow();
    expect(tx.rows.length).toBe(0);
  });

  it("propiedad: secuencias aleatorias terminan con stock = suma de movimientos", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            productId: fc.integer({ min: 1, max: 3 }),
            delta: fc.integer({ min: -20, max: 20 }).filter((d) => d !== 0),
          }),
          { minLength: 1, maxLength: 40 }
        ),
        async (items) => {
          const tx = fakeTx();
          const all: StockMovementInput[] = items.map((it, i) =>
            mv({ idempotencyKey: `k${i}`, productId: it.productId, delta: it.delta })
          );
          // Aplica en lotes de 3 y reintenta cada lote una vez: no debe cambiar nada.
          for (let i = 0; i < all.length; i += 3) {
            const chunk = all.slice(i, i + 3);
            await applyStockMovements(tx as never, chunk);
            await applyStockMovements(tx as never, chunk);
          }
          for (const pid of new Set(all.map((m) => m.productId))) {
            const expected = stockFromMovements(all.filter((m) => m.productId === pid));
            expect(tx.products.get(pid)).toBe(expected);
          }
        }
      ),
      { numRuns: 200 }
    );
  });
});
