import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { createTestDb, seedBasicCatalog, type TestDb } from "../../helpers/test-db";

// Caracterización de POST /api/sales (TEST-SALES-01).
// Documenta el comportamiento actual de la versión 0.9.74 sobre una base
// SQLite real (copia de la plantilla migrada). Los defectos conocidos se
// marcan con "DEFECTO" y enlazan al ID de riesgo de PLAN.md.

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

import { POST } from "@/app/api/sales/route";

function saleRequest(body: unknown) {
  return new Request("http://localhost:3000/api/sales", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("caracterización: POST /api/sales", () => {
  let db: TestDb;
  let seed: Awaited<ReturnType<typeof seedBasicCatalog>>;

  beforeAll(async () => {
    process.env.DEVICE_ID = "device-a";
    db = createTestDb("helios-sales");
    h.client = db.prisma;
    seed = await seedBasicCatalog(db.prisma);
    // El cajero de la sesión debe existir y ser el id 1 (autoincrement).
    h.session = { user: { id: String(seed.user.id), role: "CASHIER", name: seed.user.name } };
  });

  afterAll(async () => {
    await db.cleanup();
  });

  beforeEach(async () => {
    await db.prisma.saleItem.deleteMany();
    await db.prisma.sale.deleteMany();
    await db.prisma.cashEntry.deleteMany();
    await db.prisma.syncLog.deleteMany();
    await db.prisma.stockMovement.deleteMany();
    await db.prisma.productBatch.deleteMany();
    await db.prisma.stockAlert.deleteMany();
    await db.prisma.product.updateMany({ data: { stock: 20, active: true } });
    await db.prisma.product.update({ where: { id: seed.product2.id }, data: { stock: 5 } });
    // Apertura del libro para que sum(delta) === stock en cada prueba.
    await db.prisma.stockMovement.createMany({
      data: [
        { id: "open-1", productId: seed.product.id, delta: 20, reason: "APERTURA", refType: "apertura", idempotencyKey: `apertura-${seed.product.id}` },
        { id: "open-2", productId: seed.product2.id, delta: 5, reason: "APERTURA", refType: "apertura", idempotencyKey: `apertura-${seed.product2.id}` },
      ],
    });
  });

  it("venta simple en efectivo: crea venta, línea, caja y descuenta stock", async () => {
    const res = await POST(
      saleRequest({
        items: [{ productId: seed.product.id, quantity: 2, price: 10 }],
        paymentMethodId: seed.paymentMethod.id,
        total: 20,
        discountTotal: 0,
        cashReceived: 50,
        change: 30,
      })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.total).toBe(20);

    const sale = await db.prisma.sale.findUnique({ where: { id: body.id }, include: { items: true } });
    expect(sale?.total).toBe(20);
    expect(sale?.items).toHaveLength(1);
    expect(sale?.items[0].price).toBe(10);
    expect(sale?.items[0].productName).toBe(seed.product.name);

    const product = await db.prisma.product.findUnique({ where: { id: seed.product.id } });
    expect(product?.stock).toBe(18);

    const cash = await db.prisma.cashEntry.findMany({ where: { saleId: body.id } });
    expect(cash).toHaveLength(1);
    expect(cash[0].amount).toBe(20);
    expect(cash[0].paymentMethodId).toBe(seed.paymentMethod.id);
  });

  it("P0-SALE-02/SYNC-01: el evento sale es durable (mismo commit) y lleva el agregado completo", async () => {
    const res = await POST(
      saleRequest({
        items: [{ productId: seed.product.id, quantity: 1, price: 10 }],
        paymentMethodId: seed.paymentMethod.id,
        total: 10,
      })
    );
    expect(res.status).toBe(201);
    // Al responder, el evento ya está en el outbox (se escribió en la misma tx).
    const logs = await db.prisma.syncLog.findMany({ where: { entity: "sale" } });
    expect(logs).toHaveLength(1);
    expect(logs[0].eventId).toBeTruthy();
    const data = JSON.parse(logs[0].data);
    expect(data.payloadVersion).toBe(2);
    expect(data.sale.items).toHaveLength(1);
    expect(data.stockDeltas).toEqual([{ productId: seed.product.id, delta: -1 }]);
    expect(data.cashEntry?.amount).toBe(10);
    expect(data.batchConsumption).toEqual([{ productId: seed.product.id, quantity: 1 }]);
  });

  it("descuento manual dentro del tope (15% por defecto) se aplica", async () => {
    const res = await POST(
      saleRequest({
        items: [{ productId: seed.product.id, quantity: 2, price: 10 }],
        paymentMethodId: seed.paymentMethod.id,
        total: 19,
        discountTotal: 1,
      })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.total).toBe(19);
    expect(body.discountTotal).toBe(1);
  });

  it("descuento manual por encima del tope del cajero se rechaza con 400", async () => {
    const res = await POST(
      saleRequest({
        items: [{ productId: seed.product.id, quantity: 2, price: 10 }],
        paymentMethodId: seed.paymentMethod.id,
        total: 10,
        discountTotal: 10,
      })
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(String(body.error)).toContain("descuento manual");
  });

  it("producto dado de baja se rechaza con 400", async () => {
    await db.prisma.product.update({ where: { id: seed.product.id }, data: { active: false } });
    const res = await POST(
      saleRequest({
        items: [{ productId: seed.product.id, quantity: 1, price: 10 }],
        paymentMethodId: seed.paymentMethod.id,
        total: 10,
      })
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(String(body.error)).toContain("dado de baja");
  });

  it("P0-SALE-01/D-05: un CASHIER no puede alterar el precio del catálogo", async () => {
    const res = await POST(
      saleRequest({
        items: [{ productId: seed.product.id, quantity: 3, price: 1 }],
        paymentMethodId: seed.paymentMethod.id,
        total: 3,
      })
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(String(body.error)).toContain("no coincide con el catálogo");
    expect(await db.prisma.sale.count()).toBe(0);
  });

  it("P0-SALE-01/D-05: un ADMIN puede fijar precio manual con motivo auditado", async () => {
    h.session = { user: { id: String(seed.admin.id), role: "ADMIN", name: seed.admin.name } };
    try {
      // Sin motivo → rechazado.
      let res = await POST(
        saleRequest({
          items: [{ productId: seed.product.id, quantity: 2, price: 8 }],
          paymentMethodId: seed.paymentMethod.id,
          total: 16,
        })
      );
      expect(res.status).toBe(400);

      // Con motivo → aceptado, precio y total desde el servidor.
      res = await POST(
        saleRequest({
          items: [{ productId: seed.product.id, quantity: 2, price: 8, priceOverrideReason: "Promoción acordada" }],
          paymentMethodId: seed.paymentMethod.id,
          total: 16,
        })
      );
      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.total).toBe(16);
      expect(body.priceOverrides?.[0]?.reason).toBe("Promoción acordada");
      const item = await db.prisma.saleItem.findFirst({ where: { saleId: body.id } });
      expect(item?.price).toBe(8);
    } finally {
      h.session = { user: { id: String(seed.user.id), role: "CASHIER", name: seed.user.name } };
    }
  });

  it("P1-CASH-01/D-07: pago con tarjeta (affectsCash=false) NO genera CashEntry; efectivo sí", async () => {
    const res = await POST(
      saleRequest({
        items: [{ productId: seed.product.id, quantity: 1, price: 10 }],
        paymentMethodId: seed.cardMethod.id,
        total: 10,
      })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(await db.prisma.cashEntry.count({ where: { saleId: body.id } })).toBe(0);

    const cashRes = await POST(
      saleRequest({
        items: [{ productId: seed.product.id, quantity: 1, price: 10 }],
        paymentMethodId: seed.paymentMethod.id,
        total: 10,
        cashReceived: 20,
      })
    );
    expect(cashRes.status).toBe(201);
    const cashBody = await cashRes.json();
    expect(await db.prisma.cashEntry.count({ where: { saleId: cashBody.id } })).toBe(1);
  });

  it("FEFO: consume primero el lote que caduca antes y luego el lote sin fecha", async () => {
    const now = Date.now();
    await db.prisma.productBatch.createMany({
      data: [
        { productId: seed.product.id, quantity: 2, expiresAt: new Date(now + 10 * 86400000) },
        { productId: seed.product.id, quantity: 5, expiresAt: new Date(now + 2 * 86400000) },
        { productId: seed.product.id, quantity: 5, expiresAt: null },
      ],
    });
    const res = await POST(
      saleRequest({
        items: [{ productId: seed.product.id, quantity: 3, price: 10 }],
        paymentMethodId: seed.paymentMethod.id,
        total: 30,
      })
    );
    expect(res.status).toBe(201);
    const batches = await db.prisma.productBatch.findMany({ where: { productId: seed.product.id }, orderBy: { id: "asc" } });
    // Lote que vence en 2 días: 5 - 3 = 2; el de 10 días queda intacto (2).
    const byExpiry = batches.map((b) => ({ qty: b.quantity, days: b.expiresAt ? Math.round((b.expiresAt.getTime() - now) / 86400000) : null }));
    expect(byExpiry.find((b) => b.days === 2)?.qty).toBe(2);
    expect(byExpiry.find((b) => b.days === 10)?.qty).toBe(2);
    expect(byExpiry.find((b) => b.days === null)?.qty).toBe(5);
  });

  it("P1-FEFO-01/D-04: NO consume lotes caducados; consume el lote vigente", async () => {
    const now = Date.now();
    await db.prisma.productBatch.createMany({
      data: [
        { productId: seed.product.id, quantity: 2, expiresAt: new Date(now - 3 * 86400000) },
        { productId: seed.product.id, quantity: 5, expiresAt: new Date(now + 10 * 86400000) },
      ],
    });
    const res = await POST(
      saleRequest({
        items: [{ productId: seed.product.id, quantity: 1, price: 10 }],
        paymentMethodId: seed.paymentMethod.id,
        total: 10,
      })
    );
    expect(res.status).toBe(201);
    const batches = await db.prisma.productBatch.findMany({ where: { productId: seed.product.id }, orderBy: { id: "asc" } });
    expect(batches[0].quantity).toBe(2); // caducado intacto
    expect(batches[1].quantity).toBe(4); // vigente consumido
  });

  it("P0-SALE-02/POS-01: idempotencia del checkout (misma key no duplica venta, stock, caja ni evento)", async () => {
    const body = {
      items: [{ productId: seed.product.id, quantity: 2, price: 10 }],
      paymentMethodId: seed.paymentMethod.id,
      total: 20,
      idempotencyKey: "checkout-prueba-0001",
    };
    const res1 = await POST(saleRequest(body));
    expect(res1.status).toBe(201);
    const sale1 = await res1.json();

    const res2 = await POST(saleRequest(body));
    expect(res2.status).toBe(200);
    const sale2 = await res2.json();
    expect(sale2.id).toBe(sale1.id);
    expect(sale2.idempotentReplay).toBe(true);

    expect(await db.prisma.sale.count()).toBe(1);
    expect(await db.prisma.saleItem.count()).toBe(1);
    expect(await db.prisma.cashEntry.count()).toBe(1);
    expect(await db.prisma.syncLog.count({ where: { entity: "sale" } })).toBe(1);
    const product = await db.prisma.product.findUnique({ where: { id: seed.product.id } });
    expect(product?.stock).toBe(18);
    const movements = await db.prisma.stockMovement.findMany({ where: { productId: seed.product.id } });
    expect(movements.reduce((s, m) => s + m.delta, 0)).toBe(18);
  });

  it("P1-MONEY-01: el servidor recalcula el cambio y rechaza efectivo insuficiente", async () => {
    const res = await POST(
      saleRequest({
        items: [{ productId: seed.product.id, quantity: 2, price: 10 }],
        paymentMethodId: seed.paymentMethod.id,
        total: 20,
        cashReceived: 50,
        change: 1, // el cliente miente; el servidor manda
      })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.change).toBe(30);

    const bad = await POST(
      saleRequest({
        items: [{ productId: seed.product.id, quantity: 2, price: 10 }],
        paymentMethodId: seed.paymentMethod.id,
        total: 20,
        cashReceived: 10,
      })
    );
    expect(bad.status).toBe(400);
  });

  it("P1-STOCK-02: la venta escribe StockMovement y la caché coincide con el libro", async () => {
    const res = await POST(
      saleRequest({
        items: [{ productId: seed.product.id, quantity: 3, price: 10 }],
        paymentMethodId: seed.paymentMethod.id,
        total: 30,
      })
    );
    expect(res.status).toBe(201);
    const product = await db.prisma.product.findUnique({ where: { id: seed.product.id } });
    const movements = await db.prisma.stockMovement.findMany({ where: { productId: seed.product.id } });
    expect(movements.some((m) => m.reason === "VENTA" && m.delta === -3)).toBe(true);
    expect(movements.reduce((s, m) => s + m.delta, 0)).toBe(product?.stock);
    expect(product?.stock).toBe(17);
  });

  it("DEFECTO D-01 (política actual): venta sin stock se permite, deja stock negativo y alerta", async () => {
    await db.prisma.product.update({ where: { id: seed.product.id }, data: { stock: 1 } });
    const res = await POST(
      saleRequest({
        items: [{ productId: seed.product.id, quantity: 3, price: 10 }],
        paymentMethodId: seed.paymentMethod.id,
        total: 30,
      })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    const product = await db.prisma.product.findUnique({ where: { id: seed.product.id } });
    expect(product?.stock).toBe(-2);
    const alerts = await db.prisma.stockAlert.findMany({ where: { saleId: body.id } });
    expect(alerts).toHaveLength(1);
    expect(alerts[0].shortage).toBe(2);
  });

  it("pide autenticación cuando no hay sesión", async () => {
    const saved = h.session;
    h.session = null;
    try {
      const res = await POST(saleRequest({ items: [], paymentMethodId: 1, total: 0 }));
      expect(res.status).toBe(401);
    } finally {
      h.session = saved;
    }
  });
});
