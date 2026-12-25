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

  it("logChange asigna syncVersion monotónico por dispositivo (max+1) y eventId único", async () => {
    await logChange("device-a", "CREATE", "product", seedA.product.id, { id: seedA.product.id, name: "X" });
    await logChange("device-a", "CREATE", "product", seedA.product2.id, { id: seedA.product2.id, name: "Y" });
    const rows = await dbA.prisma.syncLog.findMany({ orderBy: { syncVersion: "asc" } });
    expect(rows).toHaveLength(2);
    expect(Number(rows[1].syncVersion)).toBe(Number(rows[0].syncVersion) + 1);
    expect(rows[0].eventId).toBeTruthy();
    expect(rows[0].eventId).not.toBe(rows[1].eventId);
  });

  it("P0-SYNC-02: logChangesBulk asigna una syncVersion única y creciente por fila", async () => {
    await logChangesBulk("device-a", "UPDATE", "product", [
      { entityId: 1, data: { price: 11 } },
      { entityId: 2, data: { price: 12 } },
      { entityId: 3, data: { price: 13 } },
    ]);
    const rows = await dbA.prisma.syncLog.findMany({ orderBy: { syncVersion: "asc" } });
    expect(rows).toHaveLength(3);
    const versions = rows.map((r) => Number(r.syncVersion));
    expect(new Set(versions).size).toBe(3);
    expect(versions[1]).toBe(versions[0] + 1);
    expect(versions[2]).toBe(versions[1] + 1);
    expect(new Set(rows.map((r) => r.eventId)).size).toBe(3);
  });

  it("P0-SYNC-01 (legacy): una venta sin payloadVersion se aplica como antes (solo venta+líneas, marcada legacy)", async () => {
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

    const applied = await dbB.prisma.syncAppliedEvent.findUnique({ where: { eventId: result.appliedEventIds[0] } });
    expect(applied?.result).toBe("legacy");
    // El receptor crea la venta con id LOCAL y registra el mapa 100 → local.
    const sale = await dbB.prisma.sale.findFirst({ include: { items: true } });
    expect(sale?.items).toHaveLength(1);
    const map = await dbB.prisma.syncEntityMap.findUnique({
      where: { entity_originDeviceId_originId: { entity: "sale", originDeviceId: "device-a", originId: 100 } },
    });
    expect(map?.localId).toBe(sale?.id);
    const product = await dbB.prisma.product.findUnique({ where: { id: seedB.product.id } });
    expect(product?.stock).toBe(20); // legacy: el stock del receptor NO cambia
    const cash = await dbB.prisma.cashEntry.findMany();
    expect(cash).toHaveLength(0); // legacy: la caja del receptor NO se replica
  });

  it("P0-SYNC-03: un evento 'product' actualiza metadatos pero NUNCA el stock local", async () => {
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
    expect(product?.stock).toBe(20); // el stock solo cambia por venta/movimiento
  });

  it("P1-SYNC-07: no marca filas locales por coincidencia de id; registra el evento aplicado", async () => {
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
        syncVersion: BigInt(500),
      },
    });
    expect(local.id).toBe(1);
    const change: SyncLogEntry = {
      id: 1, // mismo id numérico que la fila local, pero de otro dispositivo
      eventId: "evt-customer-999",
      deviceId: "device-a",
      operation: "CREATE",
      entity: "customer",
      entityId: 999,
      data: JSON.stringify({ id: 999, name: "Cliente remoto" }),
      timestamp: new Date().toISOString(),
      synced: false,
      syncVersion: 600,
    };
    const res = await applyChanges([change], "device-b");
    const localAfter = await dbB.prisma.syncLog.findUnique({ where: { id: 1 } });
    expect(localAfter?.synced).toBe(false); // la fila local NO se tocó
    expect(res.errors).toEqual([]);
    const applied = await dbB.prisma.syncAppliedEvent.findUnique({ where: { eventId: "evt-customer-999" } });
    expect(applied?.result).toBe("applied");
  });

  it("re-aplicar el mismo evento (mismo eventId) se responde skipped y no duplica", async () => {
    h.client = dbB.prisma;
    const change: SyncLogEntry = {
      id: 55,
      eventId: "evt-sale-200",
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
    const first = await applyChanges([change], "device-b");
    const second = await applyChanges([change], "device-b");
    expect(first.applied).toBe(1);
    expect(second.applied).toBe(0);
    expect(second.skipped).toBe(1);
    expect(await dbB.prisma.sale.count()).toBe(1);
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

  it("P0-SYNC-05: sin SYNC_SECRET la sincronización falla cerrada (401); con secreto válido acepta", () => {
    const prev = process.env.SYNC_SECRET;
    delete process.env.SYNC_SECRET;
    try {
      const req = new Request("http://localhost/api/sync/pull", { method: "POST" });
      expect(isSyncAuthorized(req)).toBe(false); // fail-closed
      process.env.SYNC_SECRET = "secreto-de-prueba";
      expect(isSyncAuthorized(req)).toBe(false);
      const ok = new Request("http://localhost/api/sync/pull", {
        method: "POST",
        headers: { "x-sync-secret": "secreto-de-prueba" },
      });
      expect(isSyncAuthorized(ok)).toBe(true);
      const bad = new Request("http://localhost/api/sync/pull", {
        method: "POST",
        headers: { "x-sync-secret": "otro" },
      });
      expect(isSyncAuthorized(bad)).toBe(false);
    } finally {
      if (prev === undefined) delete process.env.SYNC_SECRET;
      else process.env.SYNC_SECRET = prev;
    }
  });
});
