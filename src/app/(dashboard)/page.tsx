'use client';

import { useState, useEffect } from 'react';
import { useSession } from 'next-auth/react';
import toast from 'react-hot-toast';
import { Users, Package, DollarSign, ShoppingCart, CalendarClock, FileText, Download, Filter } from 'lucide-react';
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

export default function DashboardPage() {
  const { data: session } = useSession();
  const [stats, setStats] = useState<Stats | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [suppliers, setSuppliers] = useState<FilterOption[]>([]);
  const [departments, setDepartments] = useState<FilterOption[]>([]);
  const [filterSupplier, setFilterSupplier] = useState<string>('all');
  const [filterDepartment, setFilterDepartment] = useState<string>('all');

  useEffect(() => {
    queueMicrotask(() => {
      setFilterSupplier(localStorage.getItem(FILTER_KEYS.supplier) || 'all');
      setFilterDepartment(localStorage.getItem(FILTER_KEYS.department) || 'all');
    });
  }, []);

  useEffect(() => {
    fetch('/api/stats')
      .then((res) => res.json())
      .then((data) => {
        if (data && typeof data.totalUsers === 'number') {
          setStats(data);
          setNow(Date.now());
        }
        setLoading(false);
      })
      .catch(() => setLoading(false));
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

  const statCards = [
    {
      title: 'Total Users',
      value: stats?.totalUsers ?? 0,
      icon: Users,
      color: 'text-info-b-400',
      bg: 'bg-info-b-600/10',
    },
    {
      title: 'Total Products',
      value: stats?.totalProducts ?? 0,
      icon: Package,
      color: 'text-brand',
      bg: 'bg-brand-strong/10',
    },
    {
      title: "Today's Sales",
      value: stats?.todaySales ?? 0,
      icon: ShoppingCart,
      color: 'text-warn-400',
      bg: 'bg-warn-600/10',
    },
    {
      title: "Today's Revenue",
      value: stats ? `$${(stats.todayRevenue || 0).toFixed(2)}` : '$0.00',
      icon: DollarSign,
      color: 'text-accent2-400',
      bg: 'bg-accent2-600/10',
    },
  ];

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

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-fg">
          Welcome{session?.user?.name ? `, ${session.user.name}` : ''}!
        </h2>
        <p className="text-sm text-fg-muted mt-1">
          Here is an overview of your POS system
        </p>
      </div>

      {/* Stats Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {loading
          ? Array.from({ length: 4 }).map((_, i) => (
              <Card key={i} className="border-line bg-surface-2">
                <CardHeader className="pb-2">
                  <Skeleton className="h-4 w-24 bg-line" />
                </CardHeader>
                <CardContent>
                  <Skeleton className="h-8 w-16 bg-line" />
                </CardContent>
              </Card>
            ))
          : statCards.map((card) => {
              const Icon = card.icon;
              return (
                <Card key={card.title} className="border-line bg-surface-2">
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium text-fg-muted">
                      {card.title}
                    </CardTitle>
                    <div className={`rounded-lg p-2 ${card.bg}`}>
                      <Icon className={`h-4 w-4 ${card.color}`} />
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-fg">
                      {card.value}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
      </div>

      {/* Inventory Filters */}
      <Card className="border-line bg-surface-2">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm font-medium text-fg-muted">
            <Filter className="h-4 w-4 text-brand" />
            Filtros de inventario (caducan y stock bajo)
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-4">
          <div className="space-y-1.5">
            <Label className="text-xs text-fg-subtle">Proveedor</Label>
            <Select value={filterSupplier} onValueChange={changeSupplierFilter}>
              <SelectTrigger className="w-56 border-line-strong bg-surface-2 text-fg">
                <SelectValue placeholder="Todos los proveedores" />
              </SelectTrigger>
              <SelectContent className="border-line-strong bg-surface-2 text-fg">
                <SelectItem value="all">Todos los proveedores</SelectItem>
                {suppliers.map((s) => (
                  <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-fg-subtle">Departamento</Label>
            <Select value={filterDepartment} onValueChange={changeDepartmentFilter}>
              <SelectTrigger className="w-56 border-line-strong bg-surface-2 text-fg">
                <SelectValue placeholder="Todos los departamentos" />
              </SelectTrigger>
              <SelectContent className="border-line-strong bg-surface-2 text-fg">
                <SelectItem value="all">Todos los departamentos</SelectItem>
                {departments.map((d) => (
                  <SelectItem key={d.id} value={String(d.id)}>{d.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {(filterSupplier !== 'all' || filterDepartment !== 'all') && (
            <Button variant="outline" size="sm" onClick={clearFilters} className="border-line-strong text-fg-muted">
              Limpiar filtros
            </Button>
          )}
        </CardContent>
      </Card>

      {/* Expiring Products Alerts */}
      {stats && stats.expiringProducts && filteredExpiring.length > 0 && (
        <Card className="border-danger-900/60 bg-surface-2">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-fg">
              <CalendarClock className="h-4 w-4 text-warn-400" />
              Próximos a Caducar (60 días)
              <span className="text-xs font-normal text-fg-muted">({filteredExpiring.length})</span>
            </CardTitle>
            <Button variant="outline" size="sm" onClick={exportExpiring} className="border-warn-700/50 text-warn-300 hover:bg-warn-900/20">
              <FileText className="mr-2 h-3.5 w-3.5" />
              Exportar .txt
            </Button>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {filteredExpiring.slice(0, 15).map((b) => {
                const daysLeft = Math.ceil((new Date(b.expiresAt).getTime() - now) / (24 * 60 * 60 * 1000));
                const critical = daysLeft <= 30;
                return (
                  <div
                    key={`${b.productId}-${b.expiresAt}`}
                    className={`flex items-center justify-between rounded-lg border px-4 py-2 ${
                      critical
                        ? 'border-danger-800 bg-danger-950/40'
                        : 'border-warn-800/60 bg-warn-950/20'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-sm text-fg">{b.name}</span>
                      <span className="text-xs text-fg-muted">Vence: {new Date(b.expiresAt).toLocaleDateString('es-MX', { month: '2-digit', year: 'numeric' })}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-sm text-fg-muted">{b.quantity} piezas</span>
                      <span className={`text-sm font-medium ${critical ? 'text-danger-400' : 'text-warn-400'}`}>
                        {daysLeft <= 0 ? 'VENCIDO' : `${daysLeft} días`}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Low Stock Alerts */}
      {stats && stats.lowStockProducts && filteredLowStock.length > 0 && (
        <Card className="border-line bg-surface-2">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-fg">
              Low Stock Alerts
              <span className="text-xs font-normal text-fg-muted">({filteredLowStock.length})</span>
            </CardTitle>
            <Button variant="outline" size="sm" onClick={exportLowStock} className="border-line-strong text-fg-muted hover:bg-line">
              <Download className="mr-2 h-3.5 w-3.5" />
              Exportar .txt
            </Button>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {filteredLowStock.slice(0, 10).map((product) => (
                <div
                  key={product.id}
                  className="flex items-center justify-between rounded-lg bg-surface-2/50 px-4 py-2"
                >
                  <span className="text-sm text-fg">{product.name}</span>
                  <span className="text-sm text-danger-400 font-medium">
                    {product.stock} / {product.minStock} min
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
