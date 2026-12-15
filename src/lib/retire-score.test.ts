import { describe, it, expect } from 'vitest';
import { scoreRetirement } from './retire-score';

describe('scoreRetirement (DISENO-MEJORAS-13 §1.3)', () => {
  it('marca como retirar un producto nunca vendido con mucho stock y margen flojo', () => {
    const r = scoreRetirement({
      daysSinceLastSale: 180,
      unitsSold: 0,
      stock: 50,
      unitMargin: 5,
      price: 25,
      daysWindow: 180,
      recent30: 0,
      prior30: 0,
      penalties: 0,
    });
    expect(r.verdict).toBe('retire');
    expect(r.score).toBeGreaterThanOrEqual(70);
  });

  it('conserva un producto que se vende seguido aunque el stock sea alto', () => {
    const r = scoreRetirement({
      daysSinceLastSale: 3,
      unitsSold: 120,
      stock: 40,
      unitMargin: 60,
      price: 100,
      daysWindow: 180,
      recent30: 30,
      prior30: 25,
      penalties: 0,
    });
    expect(r.verdict).toBe('keep');
    expect(r.score).toBeLessThan(40);
  });

  it('las penalizaciones restan y pueden bajar la clasificación', () => {
    const base = {
      daysSinceLastSale: 120,
      unitsSold: 0,
      stock: 30,
      unitMargin: 4,
      price: 20,
      daysWindow: 180,
      recent30: 0,
      prior30: 0,
      penalties: 0,
    };
    const without = scoreRetirement(base);
    const withPenalty = scoreRetirement({ ...base, penalties: -20 });
    expect(withPenalty.score).toBe(without.score - 20);
  });
});
