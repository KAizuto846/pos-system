import { describe, it, expect } from 'vitest';
import { generateOccurrences, validateRecurrence, type RecurrenceRule } from './calendar-recurrence';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

describe('recurrencia del calendario (DISENO-MEJORAS-13 §3)', () => {
  it('«cada 7 días, martes, hasta 2027-03-01» genera los martes correctos', () => {
    const rule: RecurrenceRule = {
      date: new Date(2026, 11, 15, 10, 0), // mar 15 dic 2026 10:00
      kind: 'weekly',
      weekday: 2,
      until: new Date(2027, 2, 1, 23, 59),
    };
    const dates = generateOccurrences(rule, new Date(2026, 11, 1), new Date(2027, 2, 10));
    expect(dates.length).toBeGreaterThan(8);
    expect(dates.every((d) => d.getDay() === 2)).toBe(true);
    expect(dates.every((d) => d.getHours() === 10 && d.getMinutes() === 0)).toBe(true);
    expect(iso(dates[0])).toBe('2026-12-15 10:00');
    expect(dates[dates.length - 1].getTime()).toBeLessThanOrEqual(rule.until!.getTime());
  });

  it('mensual: respeta el día y salta meses que no lo tienen', () => {
    const rule: RecurrenceRule = { date: new Date(2026, 0, 31, 9, 0), kind: 'monthly' };
    const dates = generateOccurrences(rule, new Date(2026, 0, 1), new Date(2026, 5, 30));
    expect(dates.map((d) => d.getMonth())).toEqual([0, 2, 4]); // ene, mar, may (feb/abr/jun no tienen 31)
  });

  it('diario con intervalo 3 días y anual', () => {
    const daily = generateOccurrences(
      { date: new Date(2026, 11, 1, 8, 0), kind: 'daily', interval: 3 },
      new Date(2026, 11, 1),
      new Date(2026, 11, 10, 23, 59)
    );
    expect(daily.map((d) => d.getDate())).toEqual([1, 4, 7, 10]);

    const yearly = generateOccurrences(
      { date: new Date(2026, 8, 16, 12, 0), kind: 'yearly' },
      new Date(2026, 0, 1),
      new Date(2029, 11, 31)
    );
    expect(yearly.map((d) => d.getFullYear())).toEqual([2026, 2027, 2028, 2029]);
  });

  it('valida: intervalo 0 y fecha pasada se rechazan', () => {
    const now = new Date(2026, 11, 15, 12, 0);
    expect(validateRecurrence({ date: new Date(2026, 11, 20, 9, 0), kind: 'interval', interval: 0 }, now)).toMatch(/intervalo/i);
    expect(validateRecurrence({ date: new Date(2026, 0, 1, 9, 0), kind: 'interval', interval: 7 }, now)).toMatch(/ya pasó/i);
    expect(validateRecurrence({ date: new Date(2026, 11, 20, 9, 0), kind: 'interval', interval: 7 }, now)).toBeNull();
    expect(validateRecurrence({ date: new Date(2026, 11, 20, 9, 0), kind: 'monthly', dayOfMonth: 32 }, now)).toMatch(/día del mes/i);
    expect(validateRecurrence({ date: new Date(2026, 11, 20, 9, 0), kind: 'weekly', weekday: 9 }, now)).toMatch(/semana/i);
    expect(validateRecurrence({ date: new Date(2026, 11, 20, 9, 0), kind: 'none' }, now)).toBeNull();
    expect(validateRecurrence({ date: new Date(2026, 11, 20, 9, 0), kind: 'daily', until: new Date(2026, 10, 1) }, now)).toMatch(/termina antes|ya terminó/i);
  });

  it('none no genera nada y el límite de 200 se respeta', () => {
    expect(generateOccurrences({ date: new Date(), kind: 'none' }, new Date(2020, 0, 1), new Date(2030, 0, 1))).toEqual([]);
    const many = generateOccurrences(
      { date: new Date(2026, 0, 1, 8, 0), kind: 'daily' },
      new Date(2026, 0, 1),
      new Date(2030, 0, 1)
    );
    expect(many.length).toBeLessThanOrEqual(200);
  });
});
