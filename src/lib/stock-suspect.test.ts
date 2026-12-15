import { describe, it, expect } from 'vitest';
import { stockSuspectReasons } from './stock-suspect-rules';

describe('stockSuspectReasons (DISENO-MEJORAS-13 §1.4)', () => {
  it('no marca nada cuando el libro cuadra, hay piezas y no hay ajustes repetidos', () => {
    expect(
      stockSuspectReasons({ stock: 7, movementSum: 7, adjustCount30d: 0, soldToday: false })
    ).toEqual([]);
  });

  it('marca descuadre entre libro y stock', () => {
    const r = stockSuspectReasons({ stock: 10, movementSum: 12, adjustCount30d: 0, soldToday: true });
    expect(r.some((x) => x.includes('libro') || x.includes('suma'))).toBe(true);
  });

  it('no marca descuadre si el producto nunca tuvo movimientos', () => {
    const r = stockSuspectReasons({ stock: 4, movementSum: null, adjustCount30d: 0, soldToday: true });
    expect(r).toEqual([]);
  });

  it('marca stock negativo y ajustes repetidos', () => {
    const r = stockSuspectReasons({ stock: -2, movementSum: null, adjustCount30d: 5, soldToday: false });
    expect(r.length).toBeGreaterThanOrEqual(2);
    expect(r.some((x) => x.includes('negativo'))).toBe(true);
    expect(r.some((x) => x.includes('ajustes'))).toBe(true);
  });

  it('«sin piezas y sin venta hoy» solo cuando de verdad no hubo venta', () => {
    expect(stockSuspectReasons({ stock: 0, movementSum: 0, adjustCount30d: 0, soldToday: true })).toEqual([]);
    expect(stockSuspectReasons({ stock: 0, movementSum: 0, adjustCount30d: 0, soldToday: false })).toContain(
      'Sin piezas y sin venta hoy'
    );
  });
});
