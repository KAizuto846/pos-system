import { describe, it, expect } from 'vitest';
import { suggestedQuantity, planOrder, mergeLines, type AutomationProduct } from './order-automation';

const p = (over: Partial<AutomationProduct> = {}): AutomationProduct => ({
  productId: 1,
  name: 'Jabón',
  stock: 4,
  minStock: 5,
  price: 30,
  cost: 20,
  avgDailySales: 2.3,
  onOrder: 0,
  ...over,
});

describe('automatizaciones de pedidos: cantidades (DISENO-MEJORAS-13 §4.4)', () => {
  it('fórmula base: media diaria × cobertura − stock − en camino', () => {
    // 2.3 × 14 = 32.2 → 32.2 − 4 = 28.2 → ceil = 29
    const res = suggestedQuantity(p(), { leadDays: 7, safetyDays: 7 });
    expect(res.quantity).toBe(29);
    expect(res.explanation).toContain('Vendido 2.3/día · cobertura 14 días (7+7) · stock 4 · en camino 0 → pedir 29');
  });

  it('descuenta lo que ya viene en camino y respeta el mínimo', () => {
    expect(suggestedQuantity(p({ onOrder: 20 }), { leadDays: 7, safetyDays: 7 }).quantity).toBe(9);
    // stock 0, mínimo 5, sin ventas → pide lo que falta para el mínimo
    expect(suggestedQuantity(p({ stock: 0, minStock: 5, avgDailySales: 0 }), {}).quantity).toBe(5);
    // con ventas pero stock sobre el objetivo → nada
    expect(suggestedQuantity(p({ stock: 60, avgDailySales: 2.3 }), { leadDays: 7, safetyDays: 7 }).quantity).toBe(0);
  });

  it('redondea a cajas completas cuando se pide por caja', () => {
    const res = suggestedQuantity(p({ isBox: true, unitsPerBox: 12 }), { leadDays: 7, safetyDays: 7 });
    // 29 piezas → 3 cajas de 12 = 36
    expect(res.quantity).toBe(36);
    expect(res.explanation).toContain('pedir 36 (3 cajas de 12)');
  });

  it('sin ventas y stock alto no propone; con excludeNoSales se salta aunque esté bajo mínimo', () => {
    expect(suggestedQuantity(p({ stock: 30, avgDailySales: 0 }), {}).quantity).toBe(0);
    const lines = planOrder(
      [
        p({ productId: 1, stock: 0, minStock: 5, avgDailySales: 0 }),
        p({ productId: 2, name: 'Cloro', avgDailySales: 2, stock: 0, minStock: 2 }),
      ],
      { excludeNoSales: true, leadDays: 7, safetyDays: 7 }
    );
    expect(lines.map((l) => l.productId)).toEqual([2]);
  });

  it('filtros de margen mínimo y departamento', () => {
    const products = [
      p({ productId: 1, price: 30, cost: 20, departmentId: 1 }), // margen 33%
      p({ productId: 2, name: 'Caro', price: 100, cost: 60, departmentId: 1 }), // margen 40%
      p({ productId: 3, name: 'Otro depto', departmentId: 2 }),
    ];
    const lines = planOrder(products, { minMarginPct: 35, departmentIds: [1], leadDays: 7, safetyDays: 7 });
    expect(lines.map((l) => l.productId)).toEqual([2]);
  });

  it('mergeLines suma cantidades del mismo producto en el mismo día', () => {
    const a = planOrder([p({ productId: 1, onOrder: 0 })], { leadDays: 7, safetyDays: 7 });
    const b = planOrder([p({ productId: 1, onOrder: 0 })], { leadDays: 7, safetyDays: 7 });
    const merged = mergeLines([a, b]);
    expect(merged).toHaveLength(1);
    expect(merged[0].quantity).toBe(58);
  });
});
