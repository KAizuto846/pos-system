import { describe, it, expect } from 'vitest';
import {
  grossMargin,
  breakEven,
  coverageDays,
  rotation,
  hourHeatmap,
  affinity,
  ltv,
  priceSimulation,
} from './rentability';

describe('rentability (DISENO-MEJORAS-13 §12)', () => {
  it('margen bruto = neto de reembolsos − costo de lo vendido', () => {
    const r = grossMargin({ revenue: 1000, refunds: 100, cogs: 360 });
    expect(r.netRevenue).toBe(900);
    expect(r.grossMargin).toBe(540);
    expect(r.marginPct).toBeCloseTo(60, 5);
  });

  it('divide entre cero devuelve null, no Infinity', () => {
    expect(grossMargin({ revenue: 0, refunds: 0, cogs: 0 }).marginPct).toBeNull();
    expect(coverageDays(10, 0)).toBeNull();
    expect(rotation(10, 0)).toBeNull();
    expect(affinity(0, 5, 0, 10)).toBeNull();
    expect(ltv(100, 4, 1)).toBeNull();
  });

  it('punto de equilibrio: 10 000 fijos con costo variable 60 % → 25 000', () => {
    const r = breakEven(10000, 0.6);
    expect(r.amount).toBeCloseTo(25000, 5);
    expect(r.contributionRatio).toBeCloseTo(0.4, 5);
    expect(breakEven(10000, 1).amount).toBeNull();
  });

  it('cobertura y rotación', () => {
    expect(coverageDays(30, 60, 30)).toBe(15);
    expect(rotation(60, 30, 30)).toBe(2);
  });

  it('la matriz día×hora suma exactamente las ventas', () => {
    const dates = [
      new Date(2026, 11, 15, 9, 10),
      new Date(2026, 11, 15, 9, 40),
      new Date(2026, 11, 15, 18, 5),
      new Date(2026, 11, 16, 9, 0),
    ];
    const h = hourHeatmap(dates);
    expect(h.dayTotals.reduce((a, b) => a + b, 0)).toBe(4);
    expect(h.hourTotals[9]).toBe(3);
    expect(h.hourTotals[18]).toBe(1);
    expect(h.max).toBe(2); // dos tickets el mismo martes a las 9
  });

  it('afinidad: sin tickets juntos no hay afinidad; con lift alto sí', () => {
    expect(affinity(10, 10, 0, 100)).toBeNull();
    const a = affinity(20, 10, 8, 100);
    expect(a).not.toBeNull();
    expect(a!.support).toBeCloseTo(0.4, 3); // 8 de 20 tickets con A
    expect(a!.lift).toBeCloseTo(4, 2); // 0.4 / 0.1
  });

  it('LTV y simulador de precio', () => {
    expect(ltv(100, 4, 0.5)).toBe(400);
    const s = priceSimulation({ price: 100, cost: 60, units: 50, deltaPct: 10, elasticity: -1 });
    expect(s.newPrice).toBe(110);
    expect(s.newUnits).toBe(45);
    expect(s.marginDelta).toBe(250); // 45×50 = 2250 vs 50×40 = 2000
  });
});
