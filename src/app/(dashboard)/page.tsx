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
 CalendarClock,
 Download,
 Filter,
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
   <div className="grid grid-cols-1 gap-3 md:gap-4 lg:grid-cols-6 xl:grid-cols-12">
     {statsError && (
 <div className="rounded-xl border border-danger-600/40 bg-danger-600/10 px-4 py-3 text-small text-danger-700 lg:col-span-6 xl:col-span-12">
 <p className="font-semibold text-danger-700">No se pudieron cargar los datos del tablero</p>
 <p className="mt-1 text-caption">{statsError}</p>
 <button type="button" className="mt-2 text-caption font-semibold underline" onClick={() => window.location.reload()}>
 Reintentar
 </button>
 </div>
 )}

 {/* ── Encabezado: Hoy + fecha + selector de tema ── */}
 <div className="flex flex-wrap items-center justify-between gap-2 lg:col-span-6 xl:col-span-12">
 <h2 className="text-title font-semibold tracking-tight text-fg">
 Hoy
 <span className="ml-2 text-small font-normal text-fg-muted first-letter:uppercase">{today}</span>
 </h2>
 <UserThemeToggle />
 </div>

 {widgets.includes('wheat') && (
 <div className="lg:col-span-6 xl:col-span-12" style={{ order: Math.max(0, widgets.indexOf('wheat')) }}>
 <WheatField />
 </div>
 )}

 {/* ── Métricas: una sola superficie, tres cifras separadas por pelos ── */}
 {widgets.includes('kpis') && (
 <div className="lg:col-span-6 xl:col-span-12" style={{ order: Math.max(0, widgets.indexOf('kpis')) }}>
 <Card>
 {loading ? (
 <div className="grid grid-cols-1 divide-y divide-line/70 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
 {Array.from({ length: 3 }).map((_, i) => (
 <div key={i} className="p-4 sm:p-5">
 <Skeleton className="h-4 w-24" />
 <Skeleton className="mt-3 h-8 w-28" />
 <Skeleton className="mt-2 h-3 w-20" />
 </div>
 ))}
 </div>
 ) : (
 <div className="grid grid-cols-1 divide-y divide-line/70 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
 <div className="p-4 sm:p-5">
 <p className="text-small text-fg-muted">Ingresos de hoy</p>
 <p className="mt-1.5 font-mono text-figure font-semibold tracking-tight text-fg tabular-nums">
 {formatCurrency(stats?.todayRevenue || 0)}
 </p>
 <p className="mt-1 text-caption text-fg-subtle">
 {stats?.todaySales ?? 0} {stats?.todaySales === 1 ? 'venta' : 'ventas'} registradas
 </p>
 </div>
 <div className="p-4 sm:p-5">
 <p className="text-small text-fg-muted">Productos</p>
 <p className="mt-1.5 font-mono text-figure font-semibold tracking-tight text-fg tabular-nums">
 {stats?.totalProducts ?? 0}
 </p>
 <p className="mt-1 text-caption text-fg-subtle">en catálogo</p>
 </div>
 <div className="p-4 sm:p-5">
 <p className="text-small text-fg-muted">Usuarios</p>
 <p className="mt-1.5 font-mono text-figure font-semibold tracking-tight text-fg tabular-nums">
 {stats?.totalUsers ?? 0}
 </p>
 <p className="mt-1 text-caption text-fg-subtle">registrados</p>
 </div>
 </div>
 )}
 </Card>
 </div>
 )}

 {/* ── Calendario y tareas ── */}
 {widgets.includes('calendar') && (
 <div className="lg:col-span-3 xl:col-span-4" style={{ order: Math.max(0, widgets.indexOf('calendar')) }}>
 <AgendaWidget />
 </div>
 )}

 {/* ── Ventas de los últimos 7 días ── */}
 {widgets.includes('weekSales') && (
 <div className="lg:col-span-3 xl:col-span-5" style={{ order: Math.max(0, widgets.indexOf('weekSales')) }}>
 <WeekSalesWidget />
 </div>
 )}

 {/* ── Filtros de inventario ── */}
 {widgets.includes('inventoryFilters') && (
 <div className="lg:col-span-6 xl:col-span-4" style={{ order: Math.max(0, widgets.indexOf('inventoryFilters')) }}>
 <Card>
 <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
 <CardTitle className="flex items-center gap-2 text-body font-medium text-fg">
 <Filter className="h-4 w-4 text-brand-strong" />
 Filtros de inventario
 </CardTitle>
 {(filterSupplier !== 'all' || filterDepartment !== 'all') && (
 <Button variant="ghost" size="sm" onClick={clearFilters} className="h-7 text-caption text-fg-muted">
 Limpiar
 </Button>
 )}
 </CardHeader>
 <CardContent className="flex flex-wrap items-end gap-3">
 <div className="min-w-36 flex-1 space-y-1">
 <Label className="text-caption text-fg-subtle">Proveedor</Label>
 <Select value={filterSupplier} onValueChange={changeSupplierFilter}>
 <SelectTrigger className="w-full">
 <SelectValue placeholder="Todos los proveedores" />
 </SelectTrigger>
 <SelectContent>
 <SelectItem value="all">Todos los proveedores</SelectItem>
 {suppliers.map((s) => (
 <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>
 ))}
 </SelectContent>
 </Select>
 </div>
 <div className="min-w-36 flex-1 space-y-1">
 <Label className="text-caption text-fg-subtle">Departamento</Label>
 <Select value={filterDepartment} onValueChange={changeDepartmentFilter}>
 <SelectTrigger className="w-full">
 <SelectValue placeholder="Todos los departamentos" />
 </SelectTrigger>
 <SelectContent>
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

 {/* ── Alertas de inventario ── */}
 {widgets.includes('alerts') && (
 <div className="lg:col-span-6 xl:col-span-8" style={{ order: Math.max(0, widgets.indexOf('alerts')) }}>
 <Card>
 <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/70 px-4 pt-2 sm:px-5">
 <div className="flex gap-1">
 <button
 type="button"
 onClick={() => setAlertTab('stock')}
 className={`flex items-center gap-2 border-b-2 px-2.5 pb-2 pt-1.5 text-small font-medium transition-colors ${
 alertTab === 'stock'
 ? 'border-primary text-fg'
 : 'border-transparent text-fg-muted hover:text-fg'
 }`}
 >
 <AlertTriangle className="h-4 w-4" />
 Stock bajo
 <span className="font-mono text-caption text-fg-subtle tabular-nums">{filteredLowStock.length}</span>
 </button>
 <button
 type="button"
 onClick={() => setAlertTab('expiring')}
 className={`flex items-center gap-2 border-b-2 px-2.5 pb-2 pt-1.5 text-small font-medium transition-colors ${
 alertTab === 'expiring'
 ? 'border-primary text-fg'
 : 'border-transparent text-fg-muted hover:text-fg'
 }`}
 >
 <CalendarClock className="h-4 w-4" />
 Por caducar
 <span className="font-mono text-caption text-fg-subtle tabular-nums">{filteredExpiring.length}</span>
 </button>
 </div>
 {((alertTab === 'stock' && filteredLowStock.length > 0) ||
 (alertTab === 'expiring' && filteredExpiring.length > 0)) && (
 <Button variant="ghost" size="sm" onClick={alertTab === 'stock' ? exportLowStock : exportExpiring} className="h-7 text-caption text-fg-muted">
 <Download className="h-3.5 w-3.5" />
 .txt
 </Button>
 )}
 </div>

 <CardContent className="p-0">
 {alertTab === 'stock' ? (
 filteredLowStock.length === 0 ? (
 <div className="flex flex-col items-center px-4 py-10 text-center">
 <Package className="h-7 w-7 text-ok-700" />
 <p className="mt-2 text-body font-medium text-fg">Inventario saludable</p>
 <p className="mt-0.5 text-small text-fg-muted">No hay productos bajos de stock con los filtros actuales.</p>
 </div>
 ) : (
 <div>
 <ul className="divide-y divide-line/60">
 {filteredLowStock.slice(0, 12).map((product) => (
 <li key={product.id} className="flex items-center justify-between gap-3 px-4 py-2 sm:px-5">
 <span className="min-w-0 truncate text-small text-fg" title={product.name}>{product.name}</span>
 <span className={`shrink-0 font-mono text-small font-medium tabular-nums ${
 product.stock === 0 ? 'text-danger-700' : 'text-warn-700'
 }`}>
 {product.stock} / {product.minStock} mín
 </span>
 </li>
 ))}
 </ul>
 {filteredLowStock.length > 12 && (
 <p className="border-t border-line/60 px-4 py-2 text-center text-caption text-fg-subtle sm:px-5">
 y {filteredLowStock.length - 12} más…
 </p>
 )}
 </div>
 )
 ) : filteredExpiring.length === 0 ? (
 <div className="flex flex-col items-center px-4 py-10 text-center">
 <CalendarClock className="h-7 w-7 text-ok-700" />
 <p className="mt-2 text-body font-medium text-fg">Sin caducidades próximas</p>
 <p className="mt-0.5 text-small text-fg-muted">Nada por caducar en los próximos 60 días.</p>
 </div>
 ) : (
 <div>
 <ul className="divide-y divide-line/60">
 {filteredExpiring.slice(0, 12).map((b) => {
 const daysLeft = Math.ceil((new Date(b.expiresAt).getTime() - now) / (24 * 60 * 60 * 1000));
 const critical = daysLeft <= 30;
 return (
 <li key={`${b.productId}-${b.expiresAt}`} className="flex items-center justify-between gap-3 px-4 py-2 sm:px-5">
 <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
 <span className="min-w-0 truncate text-small text-fg" title={b.name}>{b.name}</span>
 <span className="shrink-0 font-mono text-caption text-fg-subtle tabular-nums">
 {b.quantity} pzs · {new Date(b.expiresAt).toLocaleDateString('es-MX', { month: '2-digit', year: 'numeric' })}
 </span>
 </div>
 <span className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-caption font-medium tabular-nums ${
 critical
 ? 'bg-danger-500/10 text-danger-700 ring-1 ring-inset ring-danger-500/25'
 : 'bg-warn-500/10 text-warn-700 ring-1 ring-inset ring-warn-500/25'
 }`}>
 {daysLeft <= 0 ? 'VENCIDO' : `${daysLeft} días`}
 </span>
 </li>
 );
 })}
 </ul>
 {filteredExpiring.length > 12 && (
 <p className="border-t border-line/60 px-4 py-2 text-center text-caption text-fg-subtle sm:px-5">
 y {filteredExpiring.length - 12} más…
 </p>
 )}
 </div>
 )}
 </CardContent>
 </Card>
 </div>
 )}

 {/* ── Accesos rápidos ── */}
 {widgets.includes('quickActions') && (
 <div className="lg:col-span-6 xl:col-span-3" style={{ order: Math.max(0, widgets.indexOf('quickActions')) }}>
 <QuickActionsWidget />
 </div>
 )}
 </div>
 );
}
