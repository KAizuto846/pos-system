import { describe, it, expect, afterAll } from "vitest";
import { createTestDb, seedBasicCatalog } from "../helpers/test-db";

// Sanidad del harness (BOOT-01): la copia de la plantilla migrada tiene el
// esquema real y admite escrituras aisladas sin tocar prisma/dev.db.
describe("harness de base de datos aislada", () => {
  const db = createTestDb("helios-harness");
  afterAll(async () => {
    await db.cleanup();
  });

  it("aplica todas las migraciones y permite crear datos sintéticos", async () => {
    const seed = await seedBasicCatalog(db.prisma);
    expect(seed.product.id).toBeGreaterThan(0);
    const count = await db.prisma.product.count();
    expect(count).toBe(2);
    const tables = await db.prisma.$queryRawUnsafe<{ name: string }[]>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('sales','sync_log','stock_movements')"
    );
    expect(tables.length).toBe(3);
  });

  it("dos bases de prueba son independientes", async () => {
    const other = createTestDb("helios-harness-2");
    try {
      expect(await other.prisma.product.count()).toBe(0);
    } finally {
      await other.cleanup();
    }
  });
});
