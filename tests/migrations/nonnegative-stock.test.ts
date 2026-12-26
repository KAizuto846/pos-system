import { describe, it, expect, afterAll } from "vitest";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { createTestDb, REPO_ROOT } from "../helpers/test-db";

// POLISH-01: la migración de stock no negativo convierte stock < 0 en 0 y
// registra el ajuste en el libro append-only. Debe ser idempotente.

function prismaMigrateDeploy(dbUrl: string) {
  const bin = path.join(REPO_ROOT, "node_modules", ".bin", process.platform === "win32" ? "prisma.cmd" : "prisma");
  execFileSync(bin, ["migrate", "deploy"], {
    cwd: REPO_ROOT,
    env: { ...process.env, DATABASE_URL: dbUrl, PRISMA_HIDE_UPDATE_MESSAGE: "1" },
    stdio: "pipe",
  });
}

describe("POLISH-01: migración 20261227000000_nonnegative_stock", () => {
  const db = createTestDb("helios-nonneg");
  afterAll(async () => {
    await db.cleanup();
  });

  it("normaliza una base existente con stock negativo sin perder el libro", async () => {
    const product = await db.prisma.product.create({
      data: { name: "Producto negativo", price: 10, cost: 5, stock: 0, active: true },
    });
    // Estado legacy: una venta sin existencia dejó stock -7 y su movimiento de
    // venta en el libro (sum(deltas) == stock). La migración aún no se registró.
    await db.prisma.stockMovement.create({
      data: {
        productId: product.id,
        delta: -7,
        reason: "VENTA",
        refType: "sale",
        refId: "legacy",
        deviceId: "",
        idempotencyKey: `legacy-sale:${product.id}`,
      },
    });
    await db.prisma.product.update({ where: { id: product.id }, data: { stock: -7 } });
    await db.prisma.$executeRawUnsafe(
      `DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261227000000_nonnegative_stock'`
    );

    prismaMigrateDeploy(db.url);

    const after = await db.prisma.product.findUnique({ where: { id: product.id } });
    expect(after?.stock).toBe(0);
    const movements = await db.prisma.stockMovement.findMany({ where: { productId: product.id } });
    expect(movements).toHaveLength(2);
    const adjustment = movements.find((m) => m.refType === "migracion");
    expect(adjustment?.delta).toBe(7);
    expect(adjustment?.refId).toBe("nonnegative_stock");
    expect(movements.reduce((s, m) => s + m.delta, 0)).toBe(after?.stock);

    // Idempotente: reaplicar no duplica el ajuste.
    prismaMigrateDeploy(db.url);
    expect(await db.prisma.stockMovement.count({ where: { productId: product.id } })).toBe(2);
    expect((await db.prisma.product.findUnique({ where: { id: product.id } }))?.stock).toBe(0);
  });
});
