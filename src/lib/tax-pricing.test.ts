import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { priceWithTaxes, taxedUnitPrice, type PricingRule, type PricingLine } from "./tax-pricing";

const always = () => true;
const rule = (over: Partial<PricingRule> = {}): PricingRule => ({
  id: 1, name: "R", percentage: 3, active: true, status: "schedule",
  scope: "ALL", scopeValue: null, conditions: [], ...over,
});
const line = (over: Partial<PricingLine> = {}): PricingLine => ({
  productId: 1, quantity: 1, basePrice: 66, supplierId: null, departmentId: null, ...over,
});
const ctx = (paymentMethodId: number | null, hourMinutes = 12 * 60) =>
  ({ paymentMethodId, hourMinutes, isRuleActiveNow: always });

describe("impuesto por método de pago (caso reportado: 66 con tarjeta, 3%)", () => {
  const cardRule = rule({ conditions: [{ type: "PAYMENT", value: "2" }] });

  it("con tarjeta (id 2) aplica el 3%: 66 → 68", () => {
    const p = priceWithTaxes([cardRule], [line()], ctx(2));
    expect(p.get(1)).toBe(68);
  });

  it("con efectivo (id 1) no aplica el impuesto", () => {
    const p = priceWithTaxes([cardRule], [line()], ctx(1));
    expect(p.get(1)).toBe(66);
  });

  it("regla forced_off nunca se cobra aunque la condición se cumpla", () => {
    const p = priceWithTaxes([rule({ ...cardRule, status: "forced_off" })], [line()], ctx(2));
    expect(p.get(1)).toBe(66);
  });

  it("regla forced_on se cobra aunque el horario no esté activo", () => {
    const off = { ...ctx(2), isRuleActiveNow: () => false };
    expect(priceWithTaxes([rule({ ...cardRule, status: "forced_on" })], [line()], off).get(1)).toBe(66);
  });
});

describe("taxedUnitPrice", () => {
  it("redondea hacia arriba al entero", () => {
    expect(taxedUnitPrice(3, 66)).toBe(68);
    expect(taxedUnitPrice(3, 100)).toBe(103);
  });
  it("0% o base 0 no cambia el precio", () => {
    expect(taxedUnitPrice(0, 50)).toBe(50);
    expect(taxedUnitPrice(15, 0)).toBe(0);
  });
  it("nunca baja el precio", () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 1000 }), fc.integer({ min: 1, max: 100000 }), (pct, base) => {
      expect(taxedUnitPrice(pct, base)).toBeGreaterThanOrEqual(base);
    }));
  });
});
