import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { createTestDb, seedBasicCatalog, type TestDb } from "../../helpers/test-db";
import { consumeBatch, addStock, monthYearToEndOfMonth } from "@/lib/stock";
import { applyStockMovements, newMovementId, stockFromMovements } from "@/lib/stock-movements";

// Caracterización de stock, lotes y FEFO (TEST-STOCK-01) sobre SQLite real.

describe("caracterización: stock, lotes y FEFO", () => {
  let db: TestDb;
  let seed: Awaited<ReturnType<typeof seedBasicCatalog>>;

  beforeAll(async () => {
    db = createTestDb("helios-stock");
    seed = await seedBasicCatalog(db.prisma);
  });

  afterAll(async () => {
    await db.cleanup();
  });

  beforeEach(async () => {
    await db.prisma.stockMovement.deleteMany();
    await db.prisma.productBatch.deleteMany();
    await db.prisma.product.update({ where: { id: seed.product.id }, data: { stock: 20 } });
  });

  const days = (n: number) => new Date(Date.now() + n * 86400000);

  it("consume lote más próximo a vencer primero y luego lotes sin fecha", async () => {
    await db.prisma.productBatch.createMany({
      data: [
        { productId: seed.product.id, quantity: 2, expiresAt: days(10) },
        { productId: seed.product.id, quantity: 3, expiresAt: days(2) },
        { productId: seed.product.id, quantity: 4, expiresAt: null },
      ],
    });
    await db.prisma.$transaction(async (tx) => {
      await consumeBatch(tx, seed.product.id, 6);
    });
    const batches = await db.prisma.productBatch.findMany({ where: { productId: seed.product.id }, orderBy: { id: "asc" } });
    // 3 del lote a 2 días, 2 del de 10 días y 1 del sin fecha.
    expect(batches.map((b) => b.quantity)).toEqual([0, 0, 3]);
  });

  it("P1-FEFO-01/D-04: omite lotes caducados y reporta cuántos saltó", async () => {
    await db.prisma.productBatch.createMany({
      data: [
        { productId: seed.product.id, quantity: 2, expiresAt: days(-1) },
        { productId: seed.product.id, quantity: 5, expiresAt: days(30) },
      ],
    });
    const res = await db.prisma.$transaction(async (tx) => consumeBatch(tx, seed.product.id, 1));
    const [expired, valid] = await db.prisma.productBatch.findMany({
      where: { productId: seed.product.id },
      orderBy: { id: "asc" },
    });
    expect(expired.quantity).toBe(2);
    expect(valid.quantity).toBe(4);
    expect(res.skippedExpired).toBe(1);
    expect(res.consumed).toEqual([{ batchId: valid.id, quantity: 1 }]);
  });

  it("consume parcialmente y no toca lotes sin existencia suficiente (deja stock libre)", async () => {
    await db.prisma.productBatch.create({ data: { productId: seed.product.id, quantity: 1, expiresAt: days(5) } });
    await db.prisma.$transaction(async (tx) => {
      await consumeBatch(tx, seed.product.id, 3);
    });
    const batches = await db.prisma.productBatch.findMany({ where: { productId: seed.product.id } });
    expect(batches[0].quantity).toBe(0);
  });

  it("addStock incrementa el stock y crea lote cuando se da caducidad", async () => {
    await db.prisma.$transaction(async (tx) => {
      await addStock(tx, seed.product.id, 5, { expiresAt: days(90), costPrice: 4 });
    });
    const product = await db.prisma.product.findUnique({ where: { id: seed.product.id } });
    expect(product?.stock).toBe(25);
    const batches = await db.prisma.productBatch.findMany({ where: { productId: seed.product.id } });
    expect(batches).toHaveLength(1);
    expect(batches[0].quantity).toBe(5);
  });

  it("addStock con finalStock fija el total y recorta lotes previos (conteo real)", async () => {
    await db.prisma.productBatch.createMany({
      data: [
        { productId: seed.product.id, quantity: 4, expiresAt: days(2) },
        { productId: seed.product.id, quantity: 4, expiresAt: days(20) },
      ],
    });
    await db.prisma.$transaction(async (tx) => {
      await addStock(tx, seed.product.id, 6, { expiresAt: days(60) }, 8);
    });
    const product = await db.prisma.product.findUnique({ where: { id: seed.product.id } });
    expect(product?.stock).toBe(8);
    const sum = (await db.prisma.productBatch.aggregate({ _sum: { quantity: true } }))._sum.quantity ?? 0;
    expect(sum).toBeLessThanOrEqual(8);
  });

  it("applyStockMovements es idempotente por idempotencyKey y actualiza la caché", async () => {
    const m = {
      id: newMovementId(),
      productId: seed.product.id,
      delta: -2,
      reason: "VENTA",
      idempotencyKey: "venta-1-producto-1",
    };
    await db.prisma.$transaction(async (tx) => {
      expect(await applyStockMovements(tx, [m])).toBe(1);
      expect(await applyStockMovements(tx, [m])).toBe(0);
    });
    const product = await db.prisma.product.findUnique({ where: { id: seed.product.id } });
    expect(product?.stock).toBe(18);
    const rows = await db.prisma.stockMovement.findMany({ where: { productId: seed.product.id } });
    expect(stockFromMovements(rows)).toBe(-2);
  });

  it("DEFECTO P1-STOCK-02: el stock puede divergir del libro de movimientos (la venta no lo alimenta)", async () => {
    // Sin movimientos registrados, la caché ya vale 20 (apertura histórica).
    const rows = await db.prisma.stockMovement.findMany();
    expect(rows).toHaveLength(0);
    const product = await db.prisma.product.findUnique({ where: { id: seed.product.id } });
    expect(product?.stock).toBe(20);
  });

  it("monthYearToEndOfMonth convierte MM/YYYY al último día del mes", () => {
    const d = monthYearToEndOfMonth("02/2027");
    expect(d?.getMonth()).toBe(1);
    expect(d?.getDate()).toBe(28);
    expect(monthYearToEndOfMonth("13/2027")).toBeNull();
    expect(monthYearToEndOfMonth("texto")).toBeNull();
  });
});
