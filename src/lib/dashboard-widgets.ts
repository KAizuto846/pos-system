export interface DashboardWidgetDef {
 id: string;
 label: string;
 description: string;
}
export const DASHBOARD_WIDGETS: DashboardWidgetDef[] = [
 { id: 'wheat', label: 'Paisaje de trigo', description: 'Campo de trigo y sol en puntos 1-bit (6:1)' },
 { id: 'kpis', label: 'Métricas principales', description: 'Ingresos de hoy, productos y usuarios' },
 { id: 'calendar', label: 'Calendario y tareas', description: 'Tareas, recordatorios y vencimientos de los próximos 7 días' },
 { id: 'weekSales', label: 'Ventas de la semana', description: 'Ingresos de los últimos 7 días en mini barras' },
 { id: 'quickActions', label: 'Accesos rápidos', description: 'Atajos a venta nueva, producto, cliente y calendario' },
 { id: 'inventoryFilters', label: 'Filtros de inventario', description: 'Proveedor y departamento' },
 { id: 'alerts', label: 'Alertas de inventario', description: 'Stock bajo y próximos a caducar' },
];
export const DEFAULT_DASHBOARD_WIDGETS = DASHBOARD_WIDGETS.map((w) => w.id);

// Lista guardada por la versión anterior (sin los widgets nuevos). Si la
// lista guardada es exactamente esa, se trató como "nunca personalizada" y se
// actualiza a la lista nueva para que los widgets nuevos aparezcan solos.
const LEGACY_DEFAULT_WIDGETS = ['wheat', 'kpis', 'inventoryFilters', 'alerts'];

export function normalizeWidgets(value: unknown): string[] {
 if (!Array.isArray(value)) return [...DEFAULT_DASHBOARD_WIDGETS];
 const valid = new Set(DASHBOARD_WIDGETS.map((w) => w.id));
 const out = Array.from(
 new Set(value.filter((v): v is string => typeof v === 'string' && valid.has(v)))
 );
 if (out.length === 0) return [...DEFAULT_DASHBOARD_WIDGETS];
 if (
 out.length === LEGACY_DEFAULT_WIDGETS.length &&
 LEGACY_DEFAULT_WIDGETS.every((id) => out.includes(id))
 ) {
 return [...DEFAULT_DASHBOARD_WIDGETS];
 }
 return out;
}
