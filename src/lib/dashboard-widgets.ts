export interface DashboardWidgetDef {
 id: string;
 label: string;
 description: string;
}
export const DASHBOARD_WIDGETS: DashboardWidgetDef[] = [
 { id: 'wheat', label: 'Paisaje de trigo', description: 'Campo de trigo y sol en puntos 1-bit (6:1)' },
 { id: 'kpis', label: 'Métricas principales', description: 'Ingresos de hoy, productos y usuarios' },
 { id: 'inventoryFilters', label: 'Filtros de inventario', description: 'Proveedor y departamento' },
 { id: 'alerts', label: 'Alertas de inventario', description: 'Stock bajo y próximos a caducar' },
];
export const DEFAULT_DASHBOARD_WIDGETS = DASHBOARD_WIDGETS.map((w) => w.id);
export function normalizeWidgets(value: unknown): string[] {
 if (!Array.isArray(value)) return [...DEFAULT_DASHBOARD_WIDGETS];
 const valid = new Set(DASHBOARD_WIDGETS.map((w) => w.id));
 const out = value.filter((v): v is string => typeof v === 'string' && valid.has(v));
 // los widgets nuevos que no estaban en la lista guardada se conservan activos
 return Array.from(new Set([...out, ...DEFAULT_DASHBOARD_WIDGETS.filter((id) => id === 'wheat' && !out.includes(id))]));
}
