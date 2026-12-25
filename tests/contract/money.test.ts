import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import fc from "fast-check";
import { createTestDb, seedBasicCatalog, type TestDb } from "../helpers/test-db";
import { fromCents, round2, roundTaxUp, taxedUnitPriceCents, toCents } from "@/lib/money";

// Contrato monetario (ADR-0002 §2.4 / P1-MONEY-01): los importes de venta,
// línea, impuesto y caja coinciden al centavo.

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
import { clearTaxRulesCache } from "@/lib/tax-rule";

function saleRequest(body: unknown) {
  return new Request("http://localhost:3000/api/sales", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("contrato: aritmética de centavos", () => {
  it("toCents/fromCents es ida y vuelta para importes de 2 decimales", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 10_000_00 }), (cents) => {
        const amount = fromCents(cents);
        expect(toCents(amount)).toBe(cents);
        expect(round2(amount)).toBe(amount);
      }),
      { numRuns: 200 }
    );
  });

  it("taxedUnitPriceCents replica ceil al entero o 2 decimales exactos", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 100_000 }),
        fc.integer({ min: 1, max: 50_000 }),
        fc.boolean(),
        (baseCents, pctHundredths, roundAmount) => {
          const pct = pctHundredths / 100;
          const result = taxedUnitPriceCents(baseCents, pct, roundAmount);
          const base = fromCents(baseCents);
          const raw = base * (1 + pct / 100);
          const expected = roundAmount
            ? Math.ceil(raw - 1e-9)
            : Math.round(raw * 100) / 100;
          expect(result).toBe(toCents(expected));
        }
      ),
      { numRuns: 200 }
    );
  });

  it("roundTaxUp redondea hacia arriba sin artefactos de coma flotante", () => {
    expect(roundTaxUp(66 * 1.03)).toBe(68);
    expect(roundTaxUp(10 * 1.1)).toBe(11);
    expect(roundTaxUp(0.1 * 1.03)).toBe(1);
    expect(roundTaxUp(99.99)).toBe(100);
  });
});

describe("contrato: venta con impuesto y caja al centavo", () => {
  let db: TestDb;
  let seed: Awaited<ReturnType<typeof seedBasicCatalog>>;

  beforeAll(async () => {
    process.env.DEVICE_ID = "device-money";
    db = createTestDb("helios-money");
    h.client = db.prisma;
    seed = await seedBasicCatalog(db.prisma);
    h.session = { user: { id: String(seed.user.id), role: "CASHIER", name: seed.user.name } };
  });

  afterAll(async () => {
    await db.cleanup();
  });

  async function reset() {
    await db.prisma.saleItem.deleteMany();
    await db.prisma.sale.deleteMany();
    await db.prisma.cashEntry.deleteMany();
    await db.prisma.saleDiscount.deleteMany();
    await db.prisma.syncLog.deleteMany();
    await db.prisma.stockMovement.deleteMany();
    await db.prisma.taxRule.deleteMany();
    clearTaxRulesCache();
    await db.prisma.product.updateMany({ data: { stock: 20 } });
    await db.prisma.product.update({ where: { id: seed.product.id }, data: { price: 66 } });
    await db.prisma.product.update({ where: { id: seed.product2.id }, data: { price: 25.5 } });
  }

  it("impuesto 3% con roundAmount=false: línea, total, taxAmount y caja coinciden", async () => {
    await reset();
    await db.prisma.taxRule.create({
      data: { name: "Recargo", percentage: 3, active: true, status: "forced_on", scope: "ALL", roundAmount: false },
    });
    const res = await postSale(
      saleRequest({
        items: [{ productId: seed.product.id, quantity: 3, price: 66 }],
        paymentMethodId: seed.paymentMethod.id,
        total: 99, // el cliente manda un total viejo; el servidor recalcula
        cashReceived: 250,
      })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    // 66 * 1.03 = 67.98 exacto por pieza → 3 × 67.98 = 203.94
    expect(body.total).toBe(203.94);
    expect(body.taxAmount).toBe(5.94);
    const sale = await db.prisma.sale.findUniqueOrThrow({ where: { id: body.id }, include: { items: true } });
    expect(sale.items[0].price).toBe(67.98);
    expect(sale.total).toBe(203.94);
    expect(sale.taxAmount).toBe(5.94);
    expect(fromCents(toCents(sale.items[0].price) * sale.items[0].quantity)).toBe(sale.total);
    const cash = await db.prisma.cashEntry.findFirstOrThrow({ where: { saleId: sale.id } });
    expect(cash.amount).toBe(sale.total);
    expect(sale.change).toBe(46.06);
  });

  it("impuesto 3% con redondeo ceil al entero (comportamiento histórico)", async () => {
    await reset();
    await db.prisma.taxRule.create({
      data: { name: "Recargo", percentage: 3, active: true, status: "forced_on", scope: "ALL", roundAmount: true },
    });
    const res = await postSale(
      saleRequest({
        items: [{ productId: seed.product.id, quantity: 2, price: 66 }],
        paymentMethodId: seed.paymentMethod.id,
        total: 132,
      })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.total).toBe(136); // 68 × 2
    expect(body.taxAmount).toBe(4);
    const sale = await db.prisma.sale.findUniqueOrThrow({ where: { id: body.id }, include: { items: true } });
    expect(sale.items[0].price).toBe(68);
  });

  it("descuento porcentual + varias líneas: total = suma de líneas − descuento", async () => {
    await reset();
    // Regla de descuento 10% en todo el carrito, autoaplicada.
    const del = await db.prisma.discountRule.create({
      data: {
        name: "10% prueba",
        kind: "percent",
        value: "10",
        scope: "all",
        autoApply: true,
        active: true,
      },
    });
    const res = await postSale(
      saleRequest({
        items: [
          { productId: seed.product.id, quantity: 2, price: 66 },
          { productId: seed.product2.id, quantity: 1, price: 25.5 },
        ],
        paymentMethodId: seed.paymentMethod.id,
        total: 0,
      })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    // Subtotal: 132 + 25.50 = 157.50 → 10% = 15.75 → total 141.75
    expect(body.total).toBe(141.75);
    expect(body.discountTotal).toBe(15.75);
    const sale = await db.prisma.sale.findUniqueOrThrow({ where: { id: body.id }, include: { items: true } });
    const lineSumCents = sale.items.reduce((s, it) => s + toCents(it.price) * it.quantity, 0);
    expect(lineSumCents - toCents(sale.discountTotal)).toBe(toCents(sale.total));
    await db.prisma.discountRule.delete({ where: { id: del.id } });
  });
});
