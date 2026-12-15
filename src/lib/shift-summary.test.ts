import { describe, it, expect } from 'vitest';
import { buildShiftSummary, type ShiftSummaryInput } from './shift-summary';

const base: ShiftSummaryInput = {
  reportId: 7,
  userName: 'Ana',
  startDate: new Date(2026, 11, 15, 8, 0),
  endDate: new Date(2026, 11, 15, 16, 0),
  totalSales: 34,
  totalAmount: 2480,
  totalRefunds: 1,
  refundAmount: 85,
  totalTax: 120,
  netAmount: 640.5,
  openingAmount: 500,
  cashDelivered: 1450,
  cashLeft: 300,
  byPaymentMethod: JSON.stringify({
    Efectivo: { count: 20, total: 1200 },
    Tarjeta: { count: 10, total: 980 },
    'Transferencia': { count: 4, total: 300 },
  }),
  details: JSON.stringify({
    products: [
      { name: 'A', quantity: 5 },
      { name: 'B', quantity: 12 },
      { name: 'C', quantity: 1 },
      { name: 'D', quantity: 9 },
      { name: 'E', quantity: 3 },
      { name: 'F', quantity: 2 },
    ],
    entries: [{ type: 'out', amount: 100 }],
  }),
};

describe('buildShiftSummary (DISENO-MEJORAS-13 §6)', () => {
  it('calcula ticket promedio, porcentajes de pago y top 5 productos', () => {
    const s = buildShiftSummary(base);
    expect(s.kpis.ticketAvg).toBeCloseTo(72.94, 2);
    expect(s.payments.map((p) => p.name)).toEqual(['Efectivo', 'Tarjeta', 'Transferencia']);
    expect(s.payments[0].pct).toBeCloseTo(48.4, 1);
    expect(s.topProducts).toHaveLength(5);
    expect(s.topProducts[0]).toEqual({ name: 'B', quantity: 12 });
  });

  it('la caja esperada = apertura + efectivo − retiros; diferencia = lo dejado − esperado', () => {
    const s = buildShiftSummary(base);
    // 500 + 1200 − 100 = 1600 esperado; dejó 300 → −1300
    expect(s.cash?.expected).toBe(1600);
    expect(s.cash?.difference).toBe(-1300);
    expect(s.whatsappText).toContain('Caja: abrió $500.00 · entregó $1,450.00 · dejó $300.00 · diferencia -$1,300.00');
  });

  it('turno sin arqueo omite la línea de caja del mensaje', () => {
    const s = buildShiftSummary({ ...base, cashDelivered: null, cashLeft: null });
    expect(s.cash).toBeNull();
    expect(s.whatsappText).not.toContain('Caja:');
    expect(s.whatsappText).toContain('Ticket promedio: $72.94');
    expect(s.whatsappText).toContain('*Cierre de turno · 15 dic 2026 · Ana*');
  });

  it('sin reembolsos se dice 0 y nunca se rompe con JSON inválido', () => {
    const s = buildShiftSummary({ ...base, totalRefunds: 0, refundAmount: 0, details: 'no-json', byPaymentMethod: '{}' });
    expect(s.whatsappText).toContain('Reembolsos: 0');
    expect(s.payments).toEqual([]);
    expect(s.topProducts).toEqual([]);
  });
});
