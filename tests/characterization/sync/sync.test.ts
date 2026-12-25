import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { createTestDb, seedBasicCatalog, type TestDb } from "../../helpers/test-db";

// Caracterización del motor P2P (TEST-SYNC-01).
// Dos bases SQLite reales (A = origen, B = receptor) creadas de la misma
// plantilla. El módulo sincroniza contra el cliente que expone el holder.

const h = vi.hoisted(() => ({ client: null as unknown }));

vi.mock("@/lib/prisma", () => ({
  get prisma() {
    return h.client;
  },
  initializePrisma: async () => {},
}));

import {
  applyChanges,
  logChange,
  logChangesBulk,
  getMyUnsyncedChanges,
  type SyncLogEntry,
} from "@/lib/sync-engine";
import { isSyncAuthorized } from "@/lib/sync-request";

describe("caracterización: sync P2P", () => {
  let dbA: TestDb;
  let dbB: TestDb;
  let seedA: Awaited<ReturnType<typeof seedBasicCatalog>>;
  let seedB: Awaited<ReturnType<typeof seedBasicCatalog>>;

  beforeAll(async () => {
    process.env.DEVICE_ID = "device-a";
    dbA = createTestDb("helios-sync-a");
    dbB = createTestDb("helios-sync-b");
    seedA = await seedBasicCatalog(dbA.prisma);
    seedB = await seedBasicCatalog(dbB.prisma);
  });

  afterAll(async () => {
    await dbA.cleanup();
    await dbB.cleanup();
  });

  beforeEach(async () => {
    for (const db of [dbA, dbB]) {
      await db.prisma.saleItem.deleteMany();
      await db.prisma.sale.deleteMany();
      await db.prisma.cashEntry.deleteMany();
      await db.prisma.syncLog.deleteMany();
      await db.prisma.productBatch.deleteMany();
      await db.prisma.stockMovement.deleteMany();
      await db.prisma.product.updateMany({ data: { stock: 20, price: 10 } });
    }
    h.client = dbA.prisma;
  });

  it("logChange asigna syncVersion basado en Date.now()", async () => {
    const before = Date.now();
    await logChange("device-a", "CREATE", "product", seedA.product.id, { id: seedA.product.id, name: "X" });
    const row = await dbA.prisma.syncLog.findFirst();
    expect(row).not.toBeNull();
    expect(Number(row!.syncVersion)).toBeGreaterThanOrEqual(before);
    expect(Number(row!.syncVersion)).toBeLessThanOrEqual(Date.now() + 5);
  });

  it("DEFECTO P0-SYNC-02: logChangesBulk comparte el mismo syncVersion en todas las filas", async () => {
    await logChangesBulk("device-a", "UPDATE", "product", [
      { entityId: 1, data: { price: 11 } },
      { entityId: 2, data: { price: 12 } },
      { entityId: 3, data: { price: 13 } },
    ]);
    const rows = await dbA.prisma.syncLog.findMany({ orderBy: { id: "asc" } });
    expect(rows).toHaveLength(3);
    const versions = new Set(rows.map((r) => r.syncVersion.toString()));
    expect(versions.size).toBe(1); // todos colisionan en (device_id, sync_version)
  });

  it("DEFECTO P0-SYNC-01: aplicar una venta crea la venta y sus líneas pero NO stock, lotes ni caja", async () => {
    h.client = dbB.prisma;
    const change: SyncLogEntry = {
      id: 100,
      deviceId: "device-a",
      operation: "CREATE",
      entity: "sale",
      entityId: 100,
      data: JSON.stringify({
        id: 100,
        total: 30,
        discountTotal: 0,
        taxAmount: 0,
        taxPercentage: 0,
        cashReceived: 50,
        change: 20,
        paymentMethodId: seedB.paymentMethod.id,
        userId: seedB.user.id,
        customerId: null,
        items: [{ productId: seedB.product.id, quantity: 3, price: 10 }],
        createdAt: new Date().toISOString(),
      }),
      timestamp: new Date().toISOString(),
      synced: false,
      syncVersion: 1000,
    };
    const result = await applyChanges([change], "device-b");
    expect(result.applied).toBe(1);
    expect(result.errors).toHaveLength(0);

    const sale = await dbB.prisma.sale.findUnique({ where: { id: 100 }, include: { items: true } });
    expect(sale?.items).toHaveLength(1);
    const product = await dbB.prisma.product.findUnique({ where: { id: seedB.product.id } });
    expect(product?.stock).toBe(20); // el stock del receptor NO cambia
    const cash = await dbB.prisma.cashEntry.findMany();
    expect(cash).toHaveLength(0); // la caja del receptor NO se replica
  });

  it("DEFECTO P0-SYNC-03: un evento 'product' con stock sobrescribe el stock local (LWW)", async () => {
    h.client = dbB.prisma;
    const change: SyncLogEntry = {
      id: 7,
      deviceId: "device-a",
      operation: "UPDATE",
      entity: "product",
      entityId: seedB.product.id,
      data: JSON.stringify({
        name: "Renombrado",
        barcode: seedB.product.barcode,
        price: 10,
        cost: 6,
        stock: 999,
        minStock: 3,
        active: true,
      }),
      timestamp: new Date().toISOString(),
      synced: false,
      syncVersion: 2000,
    };
    const res = await applyChanges([change], "device-b");
    expect(res.errors).toEqual([]);
    const product = await dbB.prisma.product.findUnique({ where: { id: seedB.product.id } });
    expect(product?.name).toBe("Renombrado");
    expect(product?.stock).toBe(999);
  });

  it("DEFECTO P1-SYNC-07: marca como synced la fila LOCAL con el mismo id que el evento remoto", async () => {
    h.client = dbB.prisma;
    // Fila local legítima del device-b con id 5 (aún no sincronizada).
    const local = await dbB.prisma.syncLog.create({
      data: {
        deviceId: "device-b",
        operation: "CREATE",
        entity: "customer",
        entityId: 50,
        data: "{}",
        synced: false,
        syncVersion: 500n,
      },
    });
    expect(local.id).toBe(1);
    const change: SyncLogEntry = {
      id: 1, // mismo id numérico que la fila local, pero de otro dispositivo
      deviceId: "device-a",
      operation: "CREATE",
      entity: "customer",
      entityId: 999,
      data: JSON.stringify({ id: 999, name: "Cliente remoto" }),
      timestamp: new Date().toISOString(),
      synced: false,
      syncVersion: 600,
    };
    await applyChanges([change], "device-b");
    const localAfter = await dbB.prisma.syncLog.findUnique({ where: { id: 1 } });
    expect(localAfter?.synced).toBe(true); // la fila local quedó marcada por error
  });

  it("re-aplicar el mismo evento de venta no duplica, pero no hay identidad de evento", async () => {
    h.client = dbB.prisma;
    const change: SyncLogEntry = {
      id: 55,
      deviceId: "device-a",
      operation: "CREATE",
      entity: "sale",
      entityId: 200,
      data: JSON.stringify({
        id: 200,
        total: 10,
        discountTotal: 0,
        paymentMethodId: seedB.paymentMethod.id,
        userId: seedB.user.id,
        items: [{ productId: seedB.product.id, quantity: 1, price: 10 }],
      }),
      timestamp: new Date().toISOString(),
      synced: false,
      syncVersion: 3000,
    };
    await applyChanges([change], "device-b");
    const second = await applyChanges([change], "device-b");
    // El receptor no distingue el duplicado por identidad: lo cuenta como applied.
    expect(second.applied).toBe(1);
    expect(await dbB.prisma.sale.count({ where: { id: 200 } })).toBe(1);
  });

  it("getMyUnsyncedChanges devuelve cambios propios posteriores al cursor", async () => {
    h.client = dbA.prisma;
    await logChange("device-a", "UPDATE", "product", 1, { price: 11 });
    await new Promise((r) => setTimeout(r, 5));
    await logChange("device-a", "UPDATE", "product", 2, { price: 12 });
    const all = await getMyUnsyncedChanges("device-a", 0, 500);
    expect(all).toHaveLength(2);
    const afterCursor = await getMyUnsyncedChanges("device-a", all[0].syncVersion, 500);
    expect(afterCursor).toHaveLength(1);
    expect(afterCursor[0].entityId).toBe(2);
  });

  it("DEFECTO P0-SYNC-05: sin SYNC_SECRET la sincronización acepta cualquier request", () => {
    const prev = process.env.SYNC_SECRET;
    delete process.env.SYNC_SECRET;
    try {
      const req = new Request("http://localhost/api/sync/pull", { method: "POST" });
      expect(isSyncAuthorized(req)).toBe(true);
      process.env.SYNC_SECRET = "secreto-de-prueba";
      expect(isSyncAuthorized(req)).toBe(false);
      const ok = new Request("http://localhost/api/sync/pull", {
        method: "POST",
        headers: { "x-sync-secret": "secreto-de-prueba" },
      });
      expect(isSyncAuthorized(ok)).toBe(true);
    } finally {
      if (prev === undefined) delete process.env.SYNC_SECRET;
      else process.env.SYNC_SECRET = prev;
    }
  });
});
