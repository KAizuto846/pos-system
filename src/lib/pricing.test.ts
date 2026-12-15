import { describe, it, expect } from 'vitest';
import { priceCart, ruleConditionsMet, type CartLine, type DiscountRuleInput, type PricingContext } from './pricing';

const ctx: PricingContext = {
  now: new Date(2026, 11, 15, 18, 0), // martes 15 dic 2026, 18:00
  customerTier: 'ORO',
  paymentMethodName: 'Efectivo',
  couponCode: null,
  firstPurchase: false,
};

const lines: CartLine[] = [
  { productId: 1, departmentId: 2, supplierId: 5, price: 120, cost: 80, quantity: 2 },
  { productId: 2, departmentId: 3, supplierId: 5, price: 50, cost: 20, quantity: 1 },
];

const baseRule = (over: Partial<DiscountRuleInput> = {}): DiscountRuleInput => ({
  id: 1,
  name: '10% departamento',
  kind: 'percent',
  value: 10,
  scope: 'department',
  scopeIds: [2],
  autoApply: true,
  priority: 10,
  stackable: true,
  active: true,
  usedTotal: 0,
  usedByCustomer: 0,
  ...over,
});

describe('motor de descuentos (DISENO-MEJORAS-13 §9)', () => {
  it('10% en departamento X solo toca sus líneas y deja el monto exacto', () => {
    const r = priceCart(lines, [baseRule({ conditions: { minTotal: 200, daysOfWeek: [1, 2, 3, 4] } })], ctx);
    // línea 1: 2 × 120 = 240 → 10% = 24; línea 2 no está en el departamento
    expect(r.discountTotal).toBe(24);
    expect(r.total).toBe(290 - 24);
    expect(r.discounts[0]).toMatchObject({ ruleId: 1, amount: 24, base: 240 });
    expect(r.lines.find((l) => l.productId === 1)).toMatchObject({ discount: 24, ruleId: 1 });
    expect(r.lines.find((l) => l.productId === 2)).toMatchObject({ discount: 0, ruleId: null });
  });

  it('BOGO 2x1 deja la unidad más barata gratis y deja rastro por línea', () => {
    const rule = baseRule({ id: 7, name: '2x1', kind: 'bogo', value: '2x1', scope: 'product', scopeIds: [1] });
    const r = priceCart([{ productId: 1, price: 100, cost: 40, quantity: 5 }], [rule], ctx);
    // 5 piezas → 2 bloques de 2 → 2 gratis → $200
    expect(r.discountTotal).toBe(200);
    expect(r.total).toBe(300);
    expect(r.discounts[0].kind).toBe('bogo');
  });

  it('cupón de un uso: usado una vez ya no aplica', () => {
    const rule = baseRule({ id: 9, name: 'CUPON5', kind: 'fixed', value: 50, scope: 'cart', autoApply: false, couponCode: 'AHORRA5', conditions: { maxUsesTotal: 1 } });
    const first = priceCart(lines, [rule], { ...ctx, couponCode: 'ahorra5' });
    expect(first.discountTotal).toBe(50);
    const second = priceCart(lines, [{ ...rule, usedTotal: 1 }], { ...ctx, couponCode: 'AHORRA5' });
    expect(second.discountTotal).toBe(0);
    // sin cupón no aplica
    expect(priceCart(lines, [rule], ctx).discountTotal).toBe(0);
  });

  it('dos reglas no acumulables: solo gana la de mayor prioridad y se explica cuál', () => {
    const a = baseRule({ id: 1, name: '10%', priority: 5 });
    const b = baseRule({ id: 2, name: '25%', priority: 20, value: 25, stackable: false });
    const c = baseRule({ id: 3, name: '5%', priority: 1, value: 5 });
    const r = priceCart(lines, [a, b, c], ctx);
    expect(r.discounts.map((d) => d.name)).toEqual(['25%']);
    expect(r.discountTotal).toBe(60);
  });

  it('costGuard y maxDiscountAmount topan el monto', () => {
    // línea 1 cuesta 60, precio 100, cantidad 1; margen mínimo 30% → piso 78 → máximo descuento 22
    const guarded = baseRule({ id: 4, name: '50%', value: 50, scope: 'product', scopeIds: [1], costGuard: { marginPctMin: 30 } });
    const one: CartLine[] = [{ productId: 1, price: 100, cost: 60, quantity: 1 }];
    const r = priceCart(one, [guarded], ctx);
    expect(r.discountTotal).toBe(22);
    expect(r.total).toBe(78);

    const capped = baseRule({ id: 5, name: 'gigante', value: 90, scope: 'cart', maxDiscountAmount: 30 });
    const r2 = priceCart(one, [capped], ctx);
    expect(r2.discountTotal).toBe(30);
  });

  it('condiciones: día, horario, mínimo, nivel, pago y primera compra', () => {
    const rule = baseRule({ conditions: { daysOfWeek: [5], timeFrom: '08:00', timeTo: '12:00' } });
    expect(ruleConditionsMet(rule, lines, ctx).ok).toBe(false);
    expect(ruleConditionsMet(rule, lines, { ...ctx, now: new Date(2026, 11, 18, 9, 0) }).ok).toBe(true);
    expect(ruleConditionsMet(baseRule({ conditions: { customerTier: ['PLATA'] } }), lines, ctx).reason).toMatch(/nivel/);
    expect(ruleConditionsMet(baseRule({ conditions: { paymentMethods: ['Tarjeta'] } }), lines, ctx).ok).toBe(false);
    expect(ruleConditionsMet(baseRule({ conditions: { firstPurchaseOnly: true } }), lines, ctx).ok).toBe(false);
    expect(ruleConditionsMet(baseRule({ conditions: { minTotal: 1000 } }), lines, ctx).reason).toMatch(/mínimo/);
  });
});
