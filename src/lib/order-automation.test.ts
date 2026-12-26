import { describe, it, expect } from 'vitest';
import { suggestedQuantity, planOrder, mergeLines, computeRangeContinuity, nextScheduledRun, lastScheduledOccurrence, isScheduleDue, type AutomationProduct } from './order-automation';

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
    expect(res.explanation).toContain('Vendido 2.3/día (30 días) · cobertura 14 días (7+7) · stock 4 · en camino 0 → pedir 29');
  });

  it('descuenta lo que ya viene en camino y respeta el mínimo', () => {
    expect(suggestedQuantity(p({ onOrder: 20 }), { leadDays: 7, safetyDays: 7 }).quantity).toBe(9);
    // FEAT-05: sin ventas no se pide nada aunque el stock este bajo el minimo
 expect(suggestedQuantity(p({ stock: 0, minStock: 5, avgDailySales: 0 }), {}).quantity).toBe(0);
 // FEAT-05: el stock minimo NO es piso cuando hay ventas (0.1 × 14 = 1.4 → 2)
 expect(suggestedQuantity(p({ stock: 0, minStock: 50, avgDailySales: 0.1 }), { leadDays: 7, safetyDays: 7 }).quantity).toBe(2);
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

describe('planOrder: cajas en CAJAS (no en piezas)', () => {
  it('orderQuantity convierte piezas redondeadas a cajas y quantity queda en piezas', () => {
    const lines = planOrder(
      [p({ isBox: true, unitsPerBox: 12 })],
      { leadDays: 7, safetyDays: 7 }
    );
    expect(lines).toHaveLength(1);
    expect(lines[0].quantity).toBe(36);       // 29 piezas → 3 cajas de 12
    expect(lines[0].orderQuantity).toBe(3);   // lo que se escribe en el pedido
    expect(lines[0].isBox).toBe(true);
  });
});

describe('continuidad de rangos: no se pierden días', () => {
  const now = new Date(2026, 11, 21, 12, 0, 0); // lun 21 dic 2026 12:00 local

  it('sin pedido previo: ventana de 30 días terminando hoy', () => {
    const c = computeRangeContinuity(now, null, 30);
    expect(c.extended).toBe(false);
    expect(c.windowDays).toBe(30);
    expect(c.dateFrom).toBe('2026-11-22');
  });

  it('último pedido hace 5 días: ventana normal de 30 días', () => {
    const last = new Date(2026, 11, 16, 10, 0, 0).toISOString();
    const c = computeRangeContinuity(now, last, 30);
    expect(c.daysSinceLast).toBe(5);
    expect(c.extended).toBe(false);
    expect(c.dateFrom).toBe('2026-11-22');
  });

  it('último pedido hace 45 días: la ventana se extiende hasta el día siguiente', () => {
    const last = new Date(2026, 10, 6, 10, 0, 0).toISOString(); // 6 nov
    const c = computeRangeContinuity(now, last, 30);
    expect(c.daysSinceLast).toBe(45);
    expect(c.extended).toBe(true);
    expect(c.dateFrom).toBe('2026-11-07');
    expect(c.windowDays).toBe(45); // 7 nov → 21 dic inclusive
  });
});

describe('calendario: próxima ejecución y catch-up', () => {
  it('nextScheduledRun con día de semana salta al siguiente', () => {
    // mié 16 dic 2026 10:00 → próximo lunes 08:00 = 21 dic
    const from = new Date(2026, 11, 16, 10, 0, 0);
    const next = nextScheduledRun({ dayOfWeek: 1, time: '08:00' }, from)!;
    expect(next.getDay()).toBe(1);
    expect(next.getDate()).toBe(21);
    expect(next.getHours()).toBe(8);
  });

  it('nextScheduledRun diario: hoy si la hora no pasó, mañana si pasó', () => {
    const morning = new Date(2026, 11, 21, 7, 0, 0);
    expect(nextScheduledRun({ time: '08:00' }, morning)!.getDate()).toBe(21);
    const evening = new Date(2026, 11, 21, 9, 0, 0);
    expect(nextScheduledRun({ time: '08:00' }, evening)!.getDate()).toBe(22);
  });

  it('lastScheduledOccurrence: la ocurrencia ya llegada más reciente (base del catch-up)', () => {
    const now = new Date(2026, 11, 21, 12, 0, 0); // lunes
    const occ = lastScheduledOccurrence({ dayOfWeek: 1, time: '08:00' }, now)!;
    expect(occ.getDate()).toBe(21);
    expect(occ.getHours()).toBe(8);

    // si el equipo estuvo apagado el lunes, el martes la ocurrencia sigue siendo el lunes
    const tuesday = new Date(2026, 11, 22, 9, 0, 0);
    const catchUp = lastScheduledOccurrence({ dayOfWeek: 1, time: '08:00' }, tuesday)!;
    expect(catchUp.getDate()).toBe(21);
  });

  it('isScheduleDue respeta la ejecución del mismo día', () => {
    const now = new Date(2026, 11, 21, 9, 30, 0);
    expect(isScheduleDue({ dayOfWeek: 1, time: '08:00' }, now, '1:2026-12-20')).toBe(true);
    expect(isScheduleDue({ dayOfWeek: 1, time: '08:00' }, now, '1:2026-12-21')).toBe(false);
  });
});
