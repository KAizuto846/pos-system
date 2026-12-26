import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { createTestDb, seedBasicCatalog, type TestDb } from "../helpers/test-db";

// Contrato de sincronización de ventas (ADR-0001 §2.4) — 2 equipos reales.
// A crea la venta por la ruta real; el evento que queda en su outbox se aplica
// en B con el motor real. B debe converger: venta, líneas, stock, lotes, caja,
// movimientos, alertas y mapa de IDs. Reaplicar no duplica.

const h = vi.hoisted(() => ({
  client: null as unknown,
  session: { user: { id: "1", role: "CASHIER", name: "Cajero Prueba" } } as {
    user: { id: string; role: string; name: string };
  } | null,
}));

vi.mock("@/lib/prisma", () => ({
  get prisma() {
    return h.client;
  },
  initializePrisma: async () => {},
}));

vi.mock("@/lib/auth", () => ({
  auth: async () => h.session,
}));

vi.mock("@/lib/domain-events", () => ({
  emitDomainEvent: async () => {},
}));

vi.mock("@/lib/audit", () => ({
  logAudit: async () => {},
  getClientIp: () => "127.0.0.1",
}));

import { POST as postSale } from "@/app/api/sales/route";
import { applyChanges, getMyUnsyncedChanges, type SyncLogEntry } from "@/lib/sync-engine";

function saleRequest(body: unknown) {
  return new Request("http://localhost:3000/api/sales", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("contrato: venta sincronizada entre dos equipos", () => {
  let dbA: TestDb;
  let dbB: TestDb;
  let seedA: Awaited<ReturnType<typeof seedBasicCatalog>>;
  let seedB: Awaited<ReturnType<typeof seedBasicCatalog>>;

  beforeAll(async () => {
    process.env.DEVICE_ID = "device-a";
    dbA = createTestDb("helios-contrato-sales-a");
    dbB = createTestDb("helios-contrato-sales-b");
    seedA = await seedBasicCatalog(dbA.prisma);
    seedB = await seedBasicCatalog(dbB.prisma);
    h.session = { user: { id: String(seedA.user.id), role: "CASHIER", name: seedA.user.name } };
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
      await db.prisma.stockAlert.deleteMany();
      await db.prisma.stockMovement.deleteMany();
      await db.prisma.productBatch.deleteMany();
      await db.prisma.syncLog.deleteMany();
      await db.prisma.syncAppliedEvent.deleteMany();
      await db.prisma.syncEntityMap.deleteMany();
      await db.prisma.product.updateMany({ data: { stock: 20 } });
      await db.prisma.stockMovement.createMany({
        data: [
          { id: `open-a-${db.file}`, productId: seedA.product.id, delta: 20, reason: "APERTURA", idempotencyKey: `apertura-${seedA.product.id}` },
        ],
      });
    }
    h.client = dbA.prisma;
  });

  it("aplica venta + stock + lotes + caja + movimientos + mapa, y es idempotente", async () => {
    // Lote vigente en ambos equipos (B debe consumirlo por cantidad).
    const expires = new Date(Date.now() + 5 * 86400000);
    await dbA.prisma.productBatch.deleteMany();
    await dbB.prisma.productBatch.deleteMany();
    await dbA.prisma.productBatch.create({ data: { productId: seedA.product.id, quantity: 5, expiresAt: expires } });
    await dbB.prisma.productBatch.create({ data: { productId: seedB.product.id, quantity: 5, expiresAt: expires } });

    h.client = dbA.prisma;
    const res = await postSale(
      saleRequest({
        items: [{ productId: seedA.product.id, quantity: 2, price: 10 }],
        paymentMethodId: seedA.paymentMethod.id,
        total: 20,
        cashReceived: 50,
        idempotencyKey: "contrato-venta-0001",
      })
    );
    expect(res.status).toBe(201);
    const saleA = await res.json();

    // Evento del outbox de A (ya está al responder: mismo commit).
    const events = (await getMyUnsyncedChanges("device-a", 0, 500)) as SyncLogEntry[];
    const saleEvent = events.find((e) => e.entity === "sale");
    expect(saleEvent).toBeTruthy();
    expect(saleEvent!.eventId).toBe("sale:contrato-venta-0001");

    // Aplicar en B.
    h.client = dbB.prisma;
    const applied = await applyChanges([saleEvent!], "device-b");
    expect(applied.errors).toEqual([]);
    expect(applied.applied).toBe(1);

    const saleB = await dbB.prisma.sale.findFirst({ include: { items: true } });
    expect(saleB).toBeTruthy();
    expect(saleB!.total).toBe(20);
    expect(saleB!.items).toHaveLength(1);
    expect(saleB!.idempotencyKey).toBe("contrato-venta-0001");

    const map = await dbB.prisma.syncEntityMap.findUnique({
      where: { entity_originDeviceId_originId: { entity: "sale", originDeviceId: "device-a", originId: saleA.id } },
    });
    expect(map?.localId).toBe(saleB!.id);

    const prodB = await dbB.prisma.product.findUnique({ where: { id: seedB.product.id } });
    expect(prodB?.stock).toBe(18);
    const movementsB = await dbB.prisma.stockMovement.findMany({ where: { productId: seedB.product.id } });
    expect(movementsB.filter((m) => m.reason === "VENTA")).toHaveLength(1);
    expect(movementsB.reduce((s, m) => s + m.delta, 0)).toBe(prodB?.stock ?? 0);

    const batchB = await dbB.prisma.productBatch.findFirst({ where: { productId: seedB.product.id } });
    expect(batchB?.quantity).toBe(3);

    const cashB = await dbB.prisma.cashEntry.findMany({ where: { saleId: saleB!.id } });
    expect(cashB).toHaveLength(1);
    expect(cashB[0].amount).toBe(20);
    expect(cashB[0].paymentMethodId).toBe(seedB.paymentMethod.id);

    // Reaplicar el mismo evento: skipped, sin duplicar nada.
    const again = await applyChanges([saleEvent!], "device-b");
    expect(again.applied).toBe(0);
    expect(again.skipped).toBe(1);
    expect(await dbB.prisma.sale.count()).toBe(1);
    expect(await dbB.prisma.cashEntry.count()).toBe(1);
    const prodBAgain = await dbB.prisma.product.findUnique({ where: { id: seedB.product.id } });
    expect(prodBAgain?.stock).toBe(18);
    expect((await dbB.prisma.productBatch.findFirst())?.quantity).toBe(3);
  });

  it("P0-SYNC-04: una venta de A con el mismo id local que una venta de B no la pisa", async () => {
    // B ya tiene su propia venta (id local 1).
    await dbB.prisma.sale.create({
      data: { total: 99, userId: seedB.user.id, paymentMethodId: seedB.paymentMethod.id, items: { create: [{ productId: seedB.product.id, quantity: 1, price: 99 }] } },
    });
    const saleBOriginal = await dbB.prisma.sale.findFirstOrThrow();

    // A crea su venta (id local 1 también, porque su tabla está vacía).
    h.client = dbA.prisma;
    const res = await postSale(
      saleRequest({
        items: [{ productId: seedA.product.id, quantity: 1, price: 10 }],
        paymentMethodId: seedA.paymentMethod.id,
        total: 10,
        idempotencyKey: "contrato-colision-0002",
      })
    );
    expect(res.status).toBe(201);
    const saleA = await res.json();

    const events = (await getMyUnsyncedChanges("device-a", 0, 500)) as SyncLogEntry[];
    const saleEvent = events.find((e) => e.entity === "sale")!;

    h.client = dbB.prisma;
    const applied = await applyChanges([saleEvent], "device-b");
    expect(applied.errors).toEqual([]);

    // La venta original de B sigue intacta y la de A queda en un id nuevo.
    const sales = await dbB.prisma.sale.findMany({ orderBy: { id: "asc" } });
    expect(sales).toHaveLength(2);
    expect(sales.find((s) => s.id === saleBOriginal.id)?.total).toBe(99);
    const saleFromA = sales.find((s) => s.id !== saleBOriginal.id);
    expect(saleFromA?.total).toBe(10);
    expect(saleFromA?.id).not.toBe(saleBOriginal.id);
    expect(saleFromA?.id).not.toBe(saleA.id); // el id local de A no se reutiliza a ciegas
    expect(await dbB.prisma.saleItem.count()).toBe(2);
  });

  it("el receptor sin existencia recorta el stock a 0 y alerta el faltante", async () => {
 // A tiene existencia (10) y vende 3 sin problema. B, por divergencia offline,
 // solo tiene 1 unidad: al aplicar la venta recorta el delta a 1 (stock 0) y
 // crea una StockAlert por las 2 piezas que no pudo descontar.
 await dbA.prisma.product.update({ where: { id: seedA.product.id }, data: { stock: 10 } });
 h.client = dbA.prisma;
 const res = await postSale(
 saleRequest({
 items: [{ productId: seedA.product.id, quantity: 3, price: 10 }],
 paymentMethodId: seedA.paymentMethod.id,
 total: 30,
 idempotencyKey: "contrato-faltante-0003",
 })
 );
 expect(res.status).toBe(201);
 const body = await res.json();
 expect(body.stockAlerts).toHaveLength(0);

 const events = (await getMyUnsyncedChanges("device-a", 0, 500)) as SyncLogEntry[];
 const saleEvent = events.find((e) => e.entity === "sale")!;

 await dbB.prisma.product.update({ where: { id: seedB.product.id }, data: { stock: 1 } });
 h.client = dbB.prisma;
 const applied = await applyChanges([saleEvent], "device-b");
 expect(applied.errors).toEqual([]);

 const saleB = await dbB.prisma.sale.findFirstOrThrow();
 const alertsB = await dbB.prisma.stockAlert.findMany({ where: { saleId: saleB.id } });
 expect(alertsB).toHaveLength(1);
 expect(alertsB[0].shortage).toBe(2);
 expect(alertsB[0].productId).toBe(seedB.product.id);
 const prodB = await dbB.prisma.product.findUnique({ where: { id: seedB.product.id } });
 expect(prodB?.stock).toBe(0);
 });

 it("stockmovement: aplica delta por el libro y deduplica por idempotencyKey", async () => {
    h.client = dbB.prisma;
    const event: SyncLogEntry = {
      id: 900,
      eventId: "evt-mov-1",
      deviceId: "device-a",
      operation: "CREATE",
      entity: "stockmovement",
      entityId: seedB.product.id,
      data: JSON.stringify({
        productId: seedB.product.id,
        delta: -4,
        reason: "AJUSTE",
        refType: "adjust",
        idempotencyKey: "adjust:device-a:1",
      }),
      timestamp: new Date().toISOString(),
      synced: false,
      syncVersion: 9,
    };
    const res = await applyChanges([event], "device-b");
    expect(res.errors).toEqual([]);
    const prodB = await dbB.prisma.product.findUnique({ where: { id: seedB.product.id } });
    expect(prodB?.stock).toBe(16);
    const mov = await dbB.prisma.stockMovement.findUnique({ where: { idempotencyKey: "adjust:device-a:1" } });
    expect(mov?.delta).toBe(-4);

    // Otro evento con la misma idempotencyKey: no se aplica dos veces.
    const dup: SyncLogEntry = { ...event, eventId: "evt-mov-2", id: 901 };
    const res2 = await applyChanges([dup], "device-b");
    expect(res2.skipped).toBe(1);
    const prodB2 = await dbB.prisma.product.findUnique({ where: { id: seedB.product.id } });
    expect(prodB2?.stock).toBe(16);
    expect(await dbB.prisma.stockMovement.count({ where: { idempotencyKey: "adjust:device-a:1" } })).toBe(1);
  });

  it("productbatch: crea/actualiza el lote mapeado sin tocar Product.stock", async () => {
    h.client = dbB.prisma;
    const event: SyncLogEntry = {
      id: 910,
      eventId: "evt-batch-1",
      deviceId: "device-a",
      operation: "CREATE",
      entity: "productbatch",
      entityId: 77,
      data: JSON.stringify({
        id: 77,
        productId: seedB.product.id,
        quantity: 6,
        expiresAt: new Date(Date.now() + 10 * 86400000).toISOString(),
        costPrice: 3.5,
      }),
      timestamp: new Date().toISOString(),
      synced: false,
      syncVersion: 10,
    };
    const res = await applyChanges([event], "device-b");
    expect(res.errors).toEqual([]);
    const batch = await dbB.prisma.productBatch.findFirst({ where: { productId: seedB.product.id } });
    expect(batch?.quantity).toBe(6);
    const prodB = await dbB.prisma.product.findUnique({ where: { id: seedB.product.id } });
    expect(prodB?.stock).toBe(20); // el stock no lo mueve el lote
  });
});
