import { describe, it, expect } from 'vitest';
import {
  maxDiscountForMargin,
  marginPct,
  simulateElasticity,
  suggestForProduct,
  suggestPromotions,
  type PromoInputs,
  type PromoProduct,
} from './promo-engine';

const NOW = new Date(2026, 11, 15, 12, 0);

const prod = (over: Partial<PromoProduct> = {}): PromoProduct => ({
  productId: 1,
  name: 'Jabón',
  stock: 40,
  cost: 20,
  price: 50,
  avgDailySales: 2,
  lastSaleAt: '2026-12-14T00:00:00.000Z',
  ...over,
});

const base = (over: Partial<PromoInputs> = {}): PromoInputs => ({
  now: NOW,
  products: [],
  batches: [],
  inactiveCustomers: 0,
  ...over,
});

describe('motor de propuestas de promoción (DISENO-MEJORAS-13 §8.4)', () => {
  it('lote por vencer en 10 días: descuento calculado, urgencia alta y valor en riesgo', () => {
    const res = simulateElasticity({ price: 50, cost: 20, unitsBase: 10, discountPct: 20 });
    // 10 × (1 + 1.5×0.2) = 13; margen nuevo = (40 − 20) × 13 = 260; actual = 30 × 10 = 300
    expect(res.unitsNew).toBe(13);
    expect(res.marginNow).toBe(300);
    expect(res.marginNew).toBe(260);
    expect(res.note).toContain('elasticidad 1.5');

    const s = suggestPromotions(
      base({
        products: [prod({ stock: 12 })],
        batches: [{ productId: 1, productName: 'Jabón', quantity: 12, costPrice: 20, expiresAt: '2026-12-25T00:00:00.000Z' }],
      })
    );
    expect(s).toHaveLength(1);
    expect(s[0].kind).toBe('caducidad');
    // días 10 → 100×(1−10/60)×0.5 = 41.67 → 41.7 (tope margen: (50−23)/50 = 54 %)
    expect(s[0].discountPct).toBeCloseTo(42.5, 1); // 9 días reales por la hora UTC del vencimiento
    expect(s[0].urgency).toBe('alta');
    expect(s[0].numbers.valorEnRiesgo).toBe(240);
    expect(s[0].reason).toContain('valor en riesgo');
  });

  it('baja rotación: cobertura mayor al doble de la deseada y respeta margen mínimo', () => {
    const s = suggestPromotions(base({ products: [prod({ stock: 90, avgDailySales: 2, price: 50, cost: 20 })] }));
    const low = s.find((x) => x.kind === 'baja_rotacion');
    expect(low).toBeDefined();
    // cobertura 45 días, deseada 14 → raw = (1 − 14/45)×100 = 68.9 → clamp 40
    expect(low!.discountPct).toBe(40);
    expect(low!.numbers.coberturaDias).toBe(45);
    expect(low!.marginAfterPct).toBeGreaterThanOrEqual(15);
  });

  it('stock parado: sin ventas en más de 60 días propone 2×1 si es de bajo costo', () => {
    const s = suggestPromotions(
      base({
        products: [prod({ productId: 7, name: 'Chicle', stock: 30, price: 12, cost: 4, avgDailySales: 0, lastSaleAt: '2026-08-01T00:00:00.000Z' })],
      })
    );
    const dead = s.find((x) => x.kind === 'stock_parado');
    expect(dead).toBeDefined();
    expect(dead!.reason).toContain('2×1');
    expect(dead!.numbers.valorInmovilizado).toBe(120);
  });

  it('clientes inactivos: solo aparece con 10 o más', () => {
    expect(suggestPromotions(base({ inactiveCustomers: 9 })).some((s) => s.kind === 'inactivos')).toBe(false);
    const s = suggestPromotions(base({ inactiveCustomers: 25 }));
    expect(s[0].kind).toBe('inactivos');
    expect(s[0].discountPct).toBe(10);
  });

  it('opción manual: ajusta el descuento al máximo que deja el margen pedido', () => {
    const p = prod({ price: 50, cost: 20, stock: 5 });
    const cap = maxDiscountForMargin(50, 20, 15); // (50 − 23)/50 = 54 %
    expect(cap).toBeCloseTo(54, 0);
    const s = suggestForProduct(p, 70, 15)!;
    expect(s.discountPct).toBeCloseTo(cap, 1);
    expect(s.title).toContain('margen negativo');
    const ok = suggestForProduct(p, 20, 15)!;
    expect(ok.discountPct).toBe(20);
    expect(marginPct(50 * 0.8, 20)).toBeCloseTo(50, 0);
  });
});
