import { describe, it, expect } from "vitest";
import { applyTaxRate } from "@/lib/tax-math";
import { applyTaxToPrice } from "@/lib/tax-rule";
import { taxedUnitPrice } from "@/lib/tax-pricing";

// POLISH-01: el redondeo del impuesto depende de la regla (roundAmount) y
// el POS debe usar exactamente la misma aritmética que el servidor.
describe("POLISH-01: redondeo de impuesto por regla", () => {
  it("roundAmount false deja el precio exacto a 2 decimales", () => {
    expect(applyTaxRate(15.5, 16, false)).toBe(17.98);
    expect(applyTaxToPrice({ active: true, percentage: 16, roundAmount: false }, 15.5)).toBe(17.98);
    expect(taxedUnitPrice(16, 15.5, false)).toBe(17.98);
  });

  it("roundAmount true (o ausente) redondea hacia arriba al entero", () => {
    expect(applyTaxRate(15.5, 16, true)).toBe(18);
    expect(applyTaxRate(15.5, 16)).toBe(18);
    expect(applyTaxToPrice({ active: true, percentage: 16 }, 15.5)).toBe(18);
    expect(taxedUnitPrice(16, 15.5, true)).toBe(18);
  });

  it("varias reglas encadenadas respetan el redondeo de cada una", () => {
    // 10 * 1.05 = 10.50 (sin redondear) * 1.16 = 12.18 (sin redondear)
    let price = 10;
    price = applyTaxRate(price, 5, false);
    price = applyTaxRate(price, 16, false);
    expect(price).toBe(12.18);
    // 10 * 1.05 = 11 (ceil) * 1.16 = 13 (ceil)
    let ceilPrice = 10;
    ceilPrice = applyTaxRate(ceilPrice, 5, true);
    ceilPrice = applyTaxRate(ceilPrice, 16, true);
    expect(ceilPrice).toBe(13);
  });
});
