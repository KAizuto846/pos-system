'use client';

// Dashboard — rediseño MD3 light: saludo contextual en español, ingreso del
// día como métrica protagonista, alertas de inventario en pestañas.
// Datos: /api/stats (+ proveedores/departamentos para filtros persistidos).

import { useState, useEffect } from 'react';
import { useSession } from 'next-auth/react';
import toast from 'react-hot-toast';
import { UserThemeToggle } from '@/components/UserThemeToggle';
import {
 Users,
 Package,
 DollarSign,
 CalendarClock,
 Download,
 Filter,
 TrendingUp,
 AlertTriangle,
} from 'lucide-react';
import {
 Card,
 CardHeader,
 CardTitle,
 CardContent,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Label } from '@/components/ui/label';
import {
 Select,
 SelectTrigger,
 SelectValue,
 SelectContent,
 SelectItem,
} from '@/components/ui/select';
import { formatCurrency } from '@/lib/utils';
import AgendaWidget from '@/components/dashboard/AgendaWidget';
import WeekSalesWidget from '@/components/dashboard/WeekSalesWidget';
import QuickActionsWidget from '@/components/dashboard/QuickActionsWidget';
import WheatField from '@/components/WheatField';
import { DEFAULT_DASHBOARD_WIDGETS } from '@/lib/dashboard-widgets';

interface LowStockProduct {
 id: number;
 name: string;
 stock: number;
 minStock: number;
 supplierId: number | null;
 supplierName: string | null;
 departmentId: number | null;
 departmentName: string | null;
}

interface ExpiringProduct {
 productId: number;
 name: string;
 stock: number;
 quantity: number;
 expiresAt: string;
 supplierId: number | null;
 supplierName: string | null;
 departmentId: number | null;
 departmentName: string | null;
}

interface Stats {
 totalUsers: number;
 totalProducts: number;
 todaySales: number;
 todayRevenue: number;
 lowStockProducts: LowStockProduct[];
 expiringProducts: ExpiringProduct[];
}

interface FilterOption {
 id: number;
 name: string;
}

const FILTER_KEYS = {
 supplier: 'dashboard.supplierFilter',
 department: 'dashboard.departmentFilter',
} as const;

// Descarga el contenido como archivo de texto plano
function downloadTextFile(filename: string, content: string) {
 const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
 const url = URL.createObjectURL(blob);
 const a = document.createElement('a');
 a.href = url;
 a.download = filename;
 document.body.appendChild(a);
 a.click();
 document.body.removeChild(a);
 URL.revokeObjectURL(url);
}

export default function DashboardPage() {
 const { data: session } = useSession();
 const [stats, setStats] = useState<Stats | null>(null);
 const [now, setNow] = useState(() => Date.now());
 const [loading, setLoading] = useState(true);
 const [statsError, setStatsError] = useState('');
 const [suppliers, setSuppliers] = useState<FilterOption[]>([]);
 const [departments, setDepartments] = useState<FilterOption[]>([]);
 const [filterSupplier, setFilterSupplier] = useState<string>('all');
 const [filterDepartment, setFilterDepartment] = useState<string>('all');
 const [alertTab, setAlertTab] = useState<'stock' | 'expiring'>('stock');
 const [widgets, setWidgets] = useState<string[]>(DEFAULT_DASHBOARD_WIDGETS);

 useEffect(() => {
 queueMicrotask(() => {
 setFilterSupplier(localStorage.getItem(FILTER_KEYS.supplier) || 'all');
 setFilterDepartment(localStorage.getItem(FILTER_KEYS.department) || 'all');
 });
 }, []);

 useEffect(() => {
 fetch('/api/dashboard-widgets', { cache: 'no-store' })
 .then((r) => (r.ok ? r.json() : null))
 .then((d) => { if (Array.isArray(d?.widgets)) setWidgets(d.widgets); })
 .catch(() => {});
 }, []);

 useEffect(() => {
 fetch('/api/stats')
 .then(async (res) => {
 // Si la API falla (sesión inválida, error de esquema) antes se dejaba
 // `stats` en null y la página quedaba completamente en blanco, sin pistas.
 if (res.status === 401) {
 window.location.replace('/login');
 return;
 }
 if (!res.ok) {
 const detalle = await res.text().catch(() => '');
 throw new Error(`HTTP ${res.status}${detalle ? ' · ' + detalle.slice(0, 160) : ''}`);
 }
 const data = await res.json();
 if (data && typeof data.totalUsers === 'number') {
 setStats(data);
 setNow(Date.now());
 setStatsError('');
 } else {
 throw new Error('Respuesta inesperada de /api/stats');
 }
 setLoading(false);
 })
 .catch((e) => {
 setStatsError(e instanceof Error ? e.message : 'No se pudieron cargar los datos');
 setLoading(false);
 });
 }, []);

 useEffect(() => {
 fetch('/api/suppliers')
 .then((res) => res.json())
 .then((data) => {
 if (Array.isArray(data)) setSuppliers(data);
 })
 .catch(() => {});
 fetch('/api/departments')
 .then((res) => res.json())
 .then((data) => {
 if (Array.isArray(data)) setDepartments(data);
 })
 .catch(() => {});
 }, []);

 const changeSupplierFilter = (value: string) => {
 setFilterSupplier(value);
 localStorage.setItem(FILTER_KEYS.supplier, value);
 };

 const changeDepartmentFilter = (value: string) => {
 setFilterDepartment(value);
 localStorage.setItem(FILTER_KEYS.department, value);
 };

 const clearFilters = () => {
 changeSupplierFilter('all');
 changeDepartmentFilter('all');
 };

 const filteredLowStock = stats?.lowStockProducts.filter((p) =>
 (filterSupplier === 'all' || p.supplierId === Number(filterSupplier)) &&
 (filterDepartment === 'all' || p.departmentId === Number(filterDepartment))
 ) ?? [];

 const filteredExpiring = stats?.expiringProducts.filter((p) =>
 (filterSupplier === 'all' || p.supplierId === Number(filterSupplier)) &&
 (filterDepartment === 'all' || p.departmentId === Number(filterDepartment))
 ) ?? [];

 const exportLowStock = () => {
 const lines: string[] = [
 `LISTA DE PRODUCTOS BAJOS / SIN STOCK`,
 `Generado: ${new Date().toLocaleString('es-MX')}`,
 `Proveedor: ${filterSupplier === 'all' ? 'Todos' : (suppliers.find(s => s.id === Number(filterSupplier))?.name || 'Todos')}`,
 `Departamento: ${filterDepartment === 'all' ? 'Todos' : (departments.find(d => d.id === Number(filterDepartment))?.name || 'Todos')}`,
 '=======================================',
 '',
 `${'Producto'.padEnd(38)}Stock`,
 '---------------------------------------',
 ...(filteredLowStock.length > 0
 ? filteredLowStock.map((p) => `${p.name.slice(0, 38).padEnd(38)}${p.stock}`)
 : ['No hay productos bajos de stock.']),
 '',
 `Total de productos: ${filteredLowStock.length}`,
 ];
 downloadTextFile(`stock-bajo-${new Date().toISOString().slice(0, 10)}.txt`, lines.join('\n'));
 toast('Archivo de stock bajo exportado');
 };

 const exportExpiring = () => {
 const lines: string[] = [
 `LISTA DE PRODUCTOS POR CADUCAR (60 dias)`,
 `Generado: ${new Date().toLocaleString('es-MX')}`,
 `Proveedor: ${filterSupplier === 'all' ? 'Todos' : (suppliers.find(s => s.id === Number(filterSupplier))?.name || 'Todos')}`,
 `Departamento: ${filterDepartment === 'all' ? 'Todos' : (departments.find(d => d.id === Number(filterDepartment))?.name || 'Todos')}`,
 '=======================================',
 '',
 `${'Producto'.padEnd(28)}${'Piezas'.padEnd(8)}Vence`,
 '---------------------------------------',
 ...(filteredExpiring.length > 0
 ? filteredExpiring.map((b) => {
 const d = new Date(b.expiresAt).toLocaleDateString('es-MX', { month: '2-digit', year: 'numeric' });
 return `${b.name.slice(0, 28).padEnd(28)}${String(b.quantity).padEnd(8)}${d}`;
 })
 : ['No hay productos próximos a caducar.']),
 '',
 `Total de lotes: ${filteredExpiring.length}`,
 ];
 downloadTextFile(`por-caducar-${new Date().toISOString().slice(0, 10)}.txt`, lines.join('\n'));
 toast('Archivo de productos por caducar exportado');
 };

 const today = new Date().toLocaleDateString('es-MX', {
 weekday: 'long',
 day: 'numeric',
 month: 'long',
 year: 'numeric',
 });

 return (
 <div className="flex flex-col gap-6">
 {/* ── Error de carga: antes la página quedaba en blanco ── */}
 {statsError && (
 <div className="rounded-xl border border-danger-600/50 bg-danger-600/15 px-4 py-3 text-sm text-danger-300">
 <p className="font-semibold text-danger-400">No se pudieron cargar los datos del tablero</p>
 <p className="mt-1 text-xs">{statsError}</p>
 <button type="button" className="mt-2 text-xs font-semibold underline" onClick={() => window.location.reload()}>
 Reintentar
 </button>
 </div>
 )}
 {/* ── Hero: Hoy + tema ── */}
 <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
 <div>
 <h2 className="text-h1 font-semibold tracking-tight text-fg">Hoy</h2>
 <p className="mt-1 text-body text-fg-muted">{today}</p>
 </div>
 <div className="flex items-center gap-3">
 <UserThemeToggle />
 </div>
 </div>


 {widgets.includes('wheat') && (<div style={{ order: Math.max(0, widgets.indexOf('wheat')) }}><WheatField /></div>) }

 {/* ── Métricas: ingreso protagonista + secundarias ── */}
 {widgets.includes('kpis') && (
 <div style={{ order: Math.max(0, widgets.indexOf('kpis')) }}>
 <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
 {loading ? (
 Array.from({ length: 4 }).map((_, i) => (
 <Card key={i} className="border-line bg-surface lg:col-span-2">
 <CardContent className="pt-6">
 <Skeleton className="h-4 w-24 bg-ink-100" />
 <Skeleton className="mt-3 h-9 w-16 bg-ink-100" />
 </CardContent>
 </Card>
 ))
 ) : (
 <>
 <Card className="border border-line bg-surface shadow-card lg:col-span-2">
 <CardContent className="flex h-full flex-col justify-between gap-6 pt-6">
 <div className="flex items-center justify-between">
 <span className="text-sm font-medium text-fg-muted">Ingresos de hoy</span>
 <DollarSign className="h-5 w-5 text-brand-strong" aria-hidden />
 </div>
 <div className="flex flex-wrap items-end justify-between gap-3 border-t border-dashed border-line pt-4">
 <span className="font-mono text-figure font-semibold tracking-tight text-fg tabular-nums">
 {formatCurrency(stats?.todayRevenue || 0)}
 </span>
 <span className="text-small text-fg-muted">
 {stats?.todaySales ?? 0} {stats?.todaySales === 1 ? 'venta' : 'ventas'}
 </span>
 </div>
 </CardContent>
 </Card>

 <Card className="border-line bg-surface">
 <CardContent className="pt-6">
 <div className="flex items-center justify-between">
 <span className="text-sm font-medium text-fg-muted">Productos</span>
 <div className="rounded-lg bg-brand-strong/10 p-2">
 <Package className="h-4 w-4 text-brand-strong" />
 </div>
 </div>
 <div className="mt-3 text-3xl font-semibold tracking-tight text-fg">
 {stats?.totalProducts ?? 0}
 </div>
 <p className="mt-1 text-small text-fg-subtle">en catálogo</p>
 </CardContent>
 </Card>

 <Card className="border-line bg-surface">
 <CardContent className="pt-6">
 <div className="flex items-center justify-between">
 <span className="text-sm font-medium text-fg-muted">Usuarios</span>
 <div className="rounded-lg bg-info-b-500/10 p-2">
 <Users className="h-4 w-4 text-info-b-600" />
 </div>
 </div>
 <div className="mt-3 text-3xl font-semibold tracking-tight text-fg">
 {stats?.totalUsers ?? 0}
 </div>
 <p className="mt-1 text-small text-fg-subtle">registrados</p>
 </CardContent>
 </Card>
 </>
 )}
 </div>
 </div>
 )}

 {/* ── Calendario y tareas ── */}
 {widgets.includes('calendar') && (
 <div style={{ order: Math.max(0, widgets.indexOf('calendar')) }}>
 <AgendaWidget />
 </div>
 )}

 {/* ── Ventas de los últimos 7 días ── */}
 {widgets.includes('weekSales') && (
 <div style={{ order: Math.max(0, widgets.indexOf('weekSales')) }}>
 <WeekSalesWidget />
 </div>
 )}

 {/* ── Accesos rápidos ── */}
 {widgets.includes('quickActions') && (
 <div style={{ order: Math.max(0, widgets.indexOf('quickActions')) }}>
 <QuickActionsWidget />
 </div>
 )}

 {/* ── Filtros de inventario ── */}
 {widgets.includes('inventoryFilters') && (
 <div style={{ order: Math.max(0, widgets.indexOf('inventoryFilters')) }}>
 <Card className="border-line bg-surface">
 <CardHeader className="flex flex-row items-center justify-between pb-3">
 <CardTitle className="flex items-center gap-2 text-body font-medium text-fg">
 <Filter className="h-4 w-4 text-brand-strong" />
 Filtros de inventario
 </CardTitle>
 {(filterSupplier !== 'all' || filterDepartment !== 'all') && (
 <Button variant="ghost" size="sm" onClick={clearFilters} className="h-8 text-fg-muted">
 Limpiar filtros
 </Button>
 )}
 </CardHeader>
 <CardContent className="flex flex-wrap items-end gap-4">
 <div className="min-w-44 flex-1 space-y-1.5 sm:flex-none">
 <Label className="text-small text-fg-muted">Proveedor</Label>
 <Select value={filterSupplier} onValueChange={changeSupplierFilter}>
 <SelectTrigger className="w-full border-line bg-canvas text-fg sm:w-56">
 <SelectValue placeholder="Todos los proveedores" />
 </SelectTrigger>
 <SelectContent className="border-line bg-surface text-fg">
 <SelectItem value="all">Todos los proveedores</SelectItem>
 {suppliers.map((s) => (
 <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>
 ))}
 </SelectContent>
 </Select>
 </div>
 <div className="min-w-44 flex-1 space-y-1.5 sm:flex-none">
 <Label className="text-small text-fg-muted">Departamento</Label>
 <Select value={filterDepartment} onValueChange={changeDepartmentFilter}>
 <SelectTrigger className="w-full border-line bg-canvas text-fg sm:w-56">
 <SelectValue placeholder="Todos los departamentos" />
 </SelectTrigger>
 <SelectContent className="border-line bg-surface text-fg">
 <SelectItem value="all">Todos los departamentos</SelectItem>
 {departments.map((d) => (
 <SelectItem key={d.id} value={String(d.id)}>{d.name}</SelectItem>
 ))}
 </SelectContent>
 </Select>
 </div>
 </CardContent>
 </Card>
 </div>
 )}

 {/* ── Alertas de inventario (pestañas) ── */}
 {widgets.includes('alerts') && (
 <div style={{ order: Math.max(0, widgets.indexOf('alerts')) }}>
 <Card className="border-line bg-surface">
 <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 pt-4">
 <div className="flex gap-1">
 <button
 type="button"
 onClick={() => setAlertTab('stock')}
 className={`flex items-center gap-2 rounded-t-lg border-b-2 px-3 pb-2.5 pt-1 text-sm font-medium transition-colors ${
 alertTab === 'stock'
 ? 'border-brand-strong text-brand-strong'
 : 'border-transparent text-fg-muted hover:text-fg'
 }`}
 >
 <AlertTriangle className="h-4 w-4" />
 Stock bajo
 <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
 alertTab === 'stock' ? 'bg-brand-strong/10 text-brand-strong' : 'bg-ink-100 text-fg-muted'
 }`}>
 {filteredLowStock.length}
 </span>
 </button>
 <button
 type="button"
 onClick={() => setAlertTab('expiring')}
 className={`flex items-center gap-2 rounded-t-lg border-b-2 px-3 pb-2.5 pt-1 text-sm font-medium transition-colors ${
 alertTab === 'expiring'
 ? 'border-brand-strong text-brand-strong'
 : 'border-transparent text-fg-muted hover:text-fg'
 }`}
 >
 <CalendarClock className="h-4 w-4" />
 Por caducar
 <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
 alertTab === 'expiring' ? 'bg-brand-strong/10 text-brand-strong' : 'bg-ink-100 text-fg-muted'
 }`}>
 {filteredExpiring.length}
 </span>
 </button>
 </div>
 {((alertTab === 'stock' && filteredLowStock.length > 0) ||
 (alertTab === 'expiring' && filteredExpiring.length > 0)) && (
 <Button variant="outline" size="sm" onClick={alertTab === 'stock' ? exportLowStock : exportExpiring} className="h-8">
 <Download className="mr-2 h-3.5 w-3.5" />
 Exportar .txt
 </Button>
 )}
 </div>

 <CardContent className="pt-4">
 {alertTab === 'stock' ? (
 filteredLowStock.length === 0 ? (
 <div className="py-10 text-center">
 <Package className="mx-auto h-10 w-10 text-ok-600" />
 <p className="mt-3 text-body font-medium text-fg">Inventario saludable</p>
 <p className="mt-1 text-sm text-fg-muted">No hay productos bajos de stock con los filtros actuales.</p>
 </div>
 ) : (
 <div className="space-y-2">
 {filteredLowStock.slice(0, 12).map((product) => (
 <div
 key={product.id}
 className="flex items-center justify-between gap-3 rounded-lg bg-canvas px-4 py-2.5 ring-1 ring-line/70"
 >
 <span className="min-w-0 truncate text-body text-fg" title={product.name}>{product.name}</span>
 <span className={`shrink-0 text-sm font-semibold ${
 product.stock === 0 ? 'text-danger-600' : 'text-warn-600'
 }`}>
 {product.stock} / {product.minStock} mín
 </span>
 </div>
 ))}
 {filteredLowStock.length > 12 && (
 <p className="pt-1 text-center text-small text-fg-subtle">
 y {filteredLowStock.length - 12} más…
 </p>
 )}
 </div>
 )
 ) : filteredExpiring.length === 0 ? (
 <div className="py-10 text-center">
 <CalendarClock className="mx-auto h-10 w-10 text-ok-600" />
 <p className="mt-3 text-body font-medium text-fg">Sin caducidades próximas</p>
 <p className="mt-1 text-sm text-fg-muted">Nada por caducar en los próximos 60 días.</p>
 </div>
 ) : (
 <div className="space-y-2">
 {filteredExpiring.slice(0, 12).map((b) => {
 const daysLeft = Math.ceil((new Date(b.expiresAt).getTime() - now) / (24 * 60 * 60 * 1000));
 const critical = daysLeft <= 30;
 return (
 <div
 key={`${b.productId}-${b.expiresAt}`}
 className={`flex flex-wrap items-center justify-between gap-2 rounded-lg px-4 py-2.5 ring-1 ${
 critical
 ? 'bg-danger-50 ring-danger-200'
 : 'bg-warn-100/60 ring-warn-200'
 }`}
 >
 <div className="flex min-w-0 items-center gap-3">
 <span className="min-w-0 truncate text-body text-fg" title={b.name}>{b.name}</span>
 <span className="shrink-0 text-xs text-fg-muted">
 {b.quantity} pzs · vence {new Date(b.expiresAt).toLocaleDateString('es-MX', { month: '2-digit', year: 'numeric' })}
 </span>
 </div>
 <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-small font-semibold ${
 critical ? 'bg-danger-100 text-danger-700' : 'bg-warn-200/70 text-warn-700'
 }`}>
 {daysLeft <= 0 ? 'VENCIDO' : `${daysLeft} días`}
 </span>
 </div>
 );
 })}
 {filteredExpiring.length > 12 && (
 <p className="pt-1 text-center text-small text-fg-subtle">
 y {filteredExpiring.length - 12} más…
 </p>
 )}
 </div>
 )}
 </CardContent>
 </Card>
 </div>
 )}
 </div>
 );
}
