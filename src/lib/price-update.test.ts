import { describe, it, expect } from 'vitest';
import {
  evaluatePriceFormula,
  validatePriceFormulaSyntax,
  PriceFormulaError,
  marginPercent,
  matchesCriteria,
  sanitizeCriteria,
  computePricePlan,
  planPriceUndo,
  type PriceProductRow,
  type PriceUpdateInput,
} from './price-update';

function product(over: Partial<PriceProductRow> = {}): PriceProductRow {
  return {
    id: 1,
    name: 'Producto',
    barcode: '0001',
    price: 100,
    cost: 60,
    stock: 10,
    active: true,
    departmentId: 1,
    supplierId: 2,
    supplierIds: [2],
    ...over,
  };
}

const input = (over: Partial<PriceUpdateInput> = {}): PriceUpdateInput => ({
  formula: 'x+35%',
  criteria: {},
  ids: [],
  ...over,
});

describe('evaluatePriceFormula', () => {
  it('x+5 suma 5 al costo', () => {
    expect(evaluatePriceFormula('x+5', 10)).toBe(15);
    expect(evaluatePriceFormula('x + 5', 10.5)).toBe(15.5);
  });

  it('x+35% suma el 35 % del costo', () => {
    expect(evaluatePriceFormula('x+35%', 10)).toBe(13.5);
    expect(evaluatePriceFormula('x+35%', 60)).toBe(81);
  });

  it('x/0.70 divide el costo entre 0.70', () => {
    expect(evaluatePriceFormula('x/0.70', 70)).toBe(100);
    expect(evaluatePriceFormula('x/0.7', 100)).toBe(142.86);
  });

  it('acepta multiplicación, paréntesis, negativos y mayúsculas', () => {
    expect(evaluatePriceFormula('x*1.35', 10)).toBe(13.5);
    expect(evaluatePriceFormula('(x+2)*1.2', 10)).toBe(14.4);
    expect(evaluatePriceFormula('X + 5', 10)).toBe(15);
    expect(evaluatePriceFormula('-x+100', 10)).toBe(90);
    expect(evaluatePriceFormula('x×1.5', 10)).toBe(15);
    expect(evaluatePriceFormula('x÷4', 10)).toBe(2.5);
  });

  it('sin redondeo guarda 2 decimales', () => {
    expect(evaluatePriceFormula('x/3', 10)).toBe(3.33);
    expect(evaluatePriceFormula('25', 99)).toBe(25);
  });

  it('redondea al entero mayor con roundCeil sin el error de coma flotante', () => {
    expect(evaluatePriceFormula('x*1.02', 10, { roundCeil: true })).toBe(11); // 10.2 -> 11
    expect(evaluatePriceFormula('x*1.1', 10, { roundCeil: true })).toBe(11); // 11.000000000000002 -> 11
    expect(evaluatePriceFormula('x+35%', 20, { roundCeil: true })).toBe(27); // 27 exacto
    expect(evaluatePriceFormula('x+0', 10, { roundCeil: true })).toBe(10);
  });

  it('rechaza fórmulas inválidas con mensajes claros', () => {
    for (const expr of ['', '   ', 'y+5', 'x+', '(x+5', 'x+5)', 'x**2', 'x+35%%', '1,5+x', 'x+5 abc']) {
      expect(() => evaluatePriceFormula(expr, 10)).toThrow(PriceFormulaError);
    }
    expect(() => evaluatePriceFormula('x/0', 10)).toThrow(/cero/);
    expect(() => evaluatePriceFormula('x-20', 10)).toThrow(/0 o negativo/);
    expect(() => evaluatePriceFormula('x*999999', 1000)).toThrow(/demasiado alto/);
    expect(() => evaluatePriceFormula('x'.repeat(70), 10)).toThrow(/larga/);
  });

  it('validatePriceFormulaSyntax no rechaza resultados negativos con costo 10', () => {
    expect(() => validatePriceFormulaSyntax('x-20')).not.toThrow();
    expect(() => validatePriceFormulaSyntax('x+')).toThrow(PriceFormulaError);
  });
});

describe('marginPercent', () => {
  it('margen sobre el precio de venta', () => {
    expect(marginPercent(100, 60)).toBe(40);
    expect(marginPercent(80, 60)).toBe(25);
    expect(marginPercent(0, 60)).toBeNull();
    expect(marginPercent(50, 60)).toBe(-20);
  });
});

describe('criteria', () => {
  it('combina condiciones con AND', () => {
    const p = product({ price: 80, cost: 60, stock: 3, departmentId: 1, supplierId: 2 });
    expect(matchesCriteria(p, { departmentId: 1, marginMin: 20, marginMax: 30 })).toBe(true); // margen 25 %
    expect(matchesCriteria(p, { departmentId: 1, marginMin: 26 })).toBe(false);
    expect(matchesCriteria(p, { stockMax: 3, priceMax: 80 })).toBe(true);
    expect(matchesCriteria(p, { stockMax: 2 })).toBe(false);
  });

  it('margen: excluye productos con precio <= 0 cuando se filtra por margen', () => {
    const p = product({ price: 0, cost: 10 });
    expect(matchesCriteria(p, { marginMin: 0 })).toBe(false);
    expect(matchesCriteria(p, { priceMax: 0 })).toBe(true);
  });

  it('proveedor: acepta supplierId directo o líneas de proveedor; "none" exige ambos vacíos', () => {
    const p = product({ supplierId: null, supplierIds: [7] });
    expect(matchesCriteria(p, { supplierId: 7 })).toBe(true);
    expect(matchesCriteria(p, { supplierId: 9 })).toBe(false);
    expect(matchesCriteria(p, { supplierId: 'none' })).toBe(false);
    expect(matchesCriteria(product({ supplierId: null, supplierIds: [] }), { supplierId: 'none' })).toBe(true);
  });

  it('búsqueda de texto sin acentos ni mayúsculas', () => {
    const p = product({ name: 'Jeringa insulina Nipro', barcode: '4968420729634' });
    expect(matchesCriteria(p, { q: 'INSULINA' })).toBe(true);
    expect(matchesCriteria(p, { q: '9620' })).toBe(false);
    expect(matchesCriteria(p, { q: '4968420729634' })).toBe(true);
    expect(matchesCriteria(product({ name: 'Paracetamol' }), { q: 'paracetamol' })).toBe(true);
  });

  it('sanitizeCriteria rechaza rangos invertidos y valores no numéricos', () => {
    const r1 = sanitizeCriteria({ priceMin: 50, priceMax: 10 });
    expect(r1.errors.some((e) => e.includes('Precio'))).toBe(true);
    const r2 = sanitizeCriteria({ marginMin: 'abc' });
    expect(r2.errors.some((e) => e.includes('Margen mínimo'))).toBe(true);
    const ok = sanitizeCriteria({ departmentId: '3', supplierId: 'none', active: 'true', marginMin: '10', marginMax: '40' });
    expect(ok.errors).toEqual([]);
    expect(ok.criteria).toMatchObject({ departmentId: 3, supplierId: 'none', active: 'true', marginMin: 10, marginMax: 40 });
  });
});

describe('computePricePlan', () => {
  const products = [
    product({ id: 1, name: 'A', price: 100, cost: 50, departmentId: 1, stock: 5 }), // margen 50
    product({ id: 2, name: 'B', price: 80, cost: 60, departmentId: 1, stock: 2 }), // margen 25
    product({ id: 3, name: 'C', price: 50, cost: 0, departmentId: 2, stock: 9 }), // sin costo
    product({ id: 4, name: 'D', price: 30, cost: 20, departmentId: 2, stock: 1 }), // margen 33.3
  ];

  it('selección por criterios: aplica la fórmula solo a los que cumplen', () => {
    const plan = computePricePlan(products, input({ formula: 'x+5', criteria: { departmentId: 1 } }));
    expect(plan.canApply).toBe(true);
    expect(plan.targets).toBe(2);
    expect(plan.changes.map((c) => [c.id, c.newPrice])).toEqual([
      [1, 55],
      [2, 65],
    ]);
    expect(plan.byCriteria).toBe(2);
    expect(plan.bySelection).toBe(0);
  });

  it('criterio de margen de ganancia combinado con otros', () => {
    const plan = computePricePlan(products, input({ formula: 'x+10%', criteria: { departmentId: 1, marginMax: 30 } }));
    expect(plan.changes.map((c) => c.id)).toEqual([2]);
    expect(plan.changes[0].newPrice).toBe(66);
    expect(plan.changes[0].marginAfter).toBeCloseTo(9.09, 2);
  });

  it('unión de criterios y selección manual sin duplicar', () => {
    const plan = computePricePlan(
      products,
      input({ formula: 'x+5', criteria: { departmentId: 1 }, ids: [2, 4] })
    );
    expect(plan.targets).toBe(3);
    expect(plan.changes.map((c) => c.id).sort()).toEqual([1, 2, 4]);
    expect(plan.byCriteria).toBe(2);
    expect(plan.bySelection).toBe(2);
  });

  it('solo selección manual', () => {
    const plan = computePricePlan(products, input({ formula: 'x*2', ids: [2] }));
    expect(plan.canApply).toBe(true);
    expect(plan.changes).toHaveLength(1);
    expect(plan.changes[0].newPrice).toBe(120);
  });

  it('omite productos sin costo que llegan por criterios (skipNoCost por defecto)', () => {
    const plan = computePricePlan(products, input({ formula: 'x+35%', criteria: { departmentId: 2 } }));
    expect(plan.omittedNoCost).toBe(1);
    expect(plan.changes.map((c) => c.id)).toEqual([4]);
    expect(plan.changes[0].newPrice).toBe(27);
    expect(plan.canApply).toBe(true);
  });

  it('un producto sin costo elegido a mano bloquea con error claro', () => {
    const plan = computePricePlan(products, input({ formula: 'x+35%', ids: [3] }));
    expect(plan.canApply).toBe(false);
    expect(plan.errors).toHaveLength(1);
    expect(plan.errors[0].id).toBe(3);
    expect(plan.errors[0].message).toMatch(/0 o negativo/);
    expect(plan.blockReasons.join(' ')).toMatch(/no se pueden calcular/);
  });

  it('bloquea si el resultado queda por debajo del costo salvo allowBelowCost', () => {
    const p = [product({ id: 1, price: 100, cost: 60 })];
    const blocked = computePricePlan(p, input({ formula: 'x-10', criteria: { marginMin: 0 } }));
    expect(blocked.canApply).toBe(false);
    expect(blocked.belowCost).toHaveLength(1);
    expect(blocked.blockReasons.join(' ')).toMatch(/debajo de su costo/);
    const allowed = computePricePlan(p, input({ formula: 'x-10', criteria: { marginMin: 0 }, allowBelowCost: true }));
    expect(allowed.canApply).toBe(true);
    expect(allowed.changes[0].belowCost).toBe(true);
  });

  it('bloquea si no hay productos o si nada cambia', () => {
    const none = computePricePlan(products, input({ criteria: { departmentId: 99 } }));
    expect(none.canApply).toBe(false);
    expect(none.blockReasons.join(' ')).toMatch(/Ningún producto/);

    const same = computePricePlan([product({ id: 1, price: 70, cost: 70 })], input({ formula: 'x', ids: [1] }));
    expect(same.canApply).toBe(false);
    expect(same.blockReasons.join(' ')).toMatch(/no cambia/);
  });

  it('sin criterios ni selección no permite aplicar', () => {
    const plan = computePricePlan(products, input({ formula: 'x+5' }));
    expect(plan.canApply).toBe(false);
    expect(plan.blockReasons.join(' ')).toMatch(/Define al menos un criterio/);
  });

  it('fórmula inválida se reporta sin lanzar', () => {
    const plan = computePricePlan(products, input({ formula: 'x+', criteria: { departmentId: 1 } }));
    expect(plan.formulaValid).toBe(false);
    expect(plan.formulaError).toBeTruthy();
    expect(plan.canApply).toBe(false);
  });

  it('checksum estable y sensible a cambios de precio', () => {
    const a = computePricePlan(products, input({ formula: 'x+5', ids: [1] }));
    const b = computePricePlan(products, input({ formula: 'x+5', ids: [1] }));
    expect(a.checksum).toBe(b.checksum);
    const mutated = products.map((p) => (p.id === 1 ? { ...p, price: p.price + 1 } : p));
    const c = computePricePlan(mutated, input({ formula: 'x+5', ids: [1] }));
    expect(c.checksum).not.toBe(a.checksum);
    const d = computePricePlan(products, input({ formula: 'x+5', ids: [1], roundCeil: true }));
    expect(d.checksum).not.toBe(a.checksum);
  });

  it('redondeo al entero mayor por producto', () => {
    const p = [product({ id: 1, price: 100, cost: 10 }), product({ id: 2, price: 100, cost: 20.2 })];
    const cent = computePricePlan(p, input({ formula: 'x+10%', ids: [1, 2] }));
    expect(cent.changes.map((c) => c.newPrice)).toEqual([11, 22.22]);
    const ceil = computePricePlan(p, input({ formula: 'x+10%', ids: [1, 2], roundCeil: true }));
    expect(ceil.changes.map((c) => c.newPrice)).toEqual([11, 23]); // 22.22 -> 23
  });

  it('marca saltos grandes (>3x) y resume estadísticas', () => {
    const plan = computePricePlan([product({ id: 1, price: 10, cost: 7 })], input({ formula: 'x*5', ids: [1] }));
    expect(plan.changes[0].newPrice).toBe(35);
    expect(plan.changes[0].bigJump).toBe(true);
    expect(plan.bigJumpCount).toBe(1);
    expect(plan.stats.totalBefore).toBe(10);
    expect(plan.stats.totalAfter).toBe(35);
    expect(plan.stats.avgDeltaPct).toBe(250);
  });
});

describe('planPriceUndo', () => {
  const items = [
    { id: 1, name: 'A', oldPrice: 20, newPrice: 25 },
    { id: 2, name: 'B', oldPrice: 10, newPrice: 15 },
    { id: 3, name: 'C', oldPrice: 40, newPrice: 50 },
    { id: 4, name: 'D', oldPrice: 5, newPrice: 6 },
  ];

  it('revierte los que siguen con el precio de la subida', () => {
    const plan = planPriceUndo(items, { 1: 25, 2: 15, 3: 50, 4: 6 });
    expect(plan.revert.map((i) => i.id)).toEqual([1, 2, 3, 4]);
    expect(plan.conflicts).toEqual([]);
    expect(plan.alreadyOld).toBe(0);
  });

  it('no toca los que cambiaron después y los reporta como conflicto', () => {
    const plan = planPriceUndo(items, { 1: 25, 2: 99, 3: 40, 4: 6 });
    expect(plan.revert.map((i) => i.id)).toEqual([1, 4]);
    expect(plan.alreadyOld).toBe(1); // 3 ya está en oldPrice
    expect(plan.conflicts).toHaveLength(1);
    expect(plan.conflicts[0]).toMatchObject({ id: 2, currentPrice: 99, oldPrice: 10, newPrice: 15 });
  });

  it('cuenta productos inexistentes y tolera diferencias de coma flotante', () => {
    const plan = planPriceUndo(items, { 1: 25.0000001, 2: 14.9999, 4: 100 });
    expect(plan.revert.map((i) => i.id)).toEqual([1, 2]);
    expect(plan.missing).toBe(1); // 3
    expect(plan.conflicts.map((c) => c.id)).toEqual([4]);
  });
});
