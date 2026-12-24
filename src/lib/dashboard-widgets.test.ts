import { describe, expect, it } from 'vitest';
import { DASHBOARD_WIDGETS, DEFAULT_DASHBOARD_WIDGETS, normalizeWidgets } from './dashboard-widgets';

describe('dashboard-widgets', () => {
  it('incluye los widgets nuevos pedidos (calendario, ventas, accesos)', () => {
    const ids = DASHBOARD_WIDGETS.map((w) => w.id);
    expect(ids).toContain('calendar');
    expect(ids).toContain('weekSales');
    expect(ids).toContain('quickActions');
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('sin valor guardado devuelve los predeterminados', () => {
    expect(normalizeWidgets(undefined)).toEqual(DEFAULT_DASHBOARD_WIDGETS);
    expect(normalizeWidgets(null)).toEqual(DEFAULT_DASHBOARD_WIDGETS);
    expect(normalizeWidgets('nope')).toEqual(DEFAULT_DASHBOARD_WIDGETS);
  });

  it('la lista predeterminada de la versión anterior se actualiza a la nueva', () => {
    expect(normalizeWidgets(['wheat', 'kpis', 'inventoryFilters', 'alerts'])).toEqual(DEFAULT_DASHBOARD_WIDGETS);
    expect(normalizeWidgets(['alerts', 'wheat', 'kpis', 'inventoryFilters'])).toEqual(DEFAULT_DASHBOARD_WIDGETS);
  });

  it('respeta una personalización y descarta ids desconocidos', () => {
    expect(normalizeWidgets(['calendar', 'kpis', 'fantasma', 'kpis'])).toEqual(['calendar', 'kpis']);
  });

  it('lista completamente inválida cae a los predeterminados', () => {
    expect(normalizeWidgets(['fantasma', 5])).toEqual(DEFAULT_DASHBOARD_WIDGETS);
  });
});
