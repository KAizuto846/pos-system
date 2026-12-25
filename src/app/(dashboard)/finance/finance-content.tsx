'use client';
import { useConfirm } from '@/components/ui/confirm-dialog';

import { useState, useEffect, useCallback } from 'react';
import {
  DollarSign, TrendingUp, TrendingDown, Wallet, Calendar,
  Plus, ArrowUpFromLine, ArrowDownToLine, History, RefreshCw,
  Loader2, Search, Package, Filter, Clock, Landmark,
  ArrowRightLeft, Download, Upload, RotateCcw, ListChecks,
 ShoppingCart, HandCoins, Banknote, CreditCard, ClipboardList, Undo2, HelpCircle, type LucideIcon,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import {
  Dialog, DialogContent, DialogHeader, DialogFooter,
  DialogTitle, DialogDescription, DialogClose,
} from '@/components/ui/dialog';
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatCurrency } from '@/lib/utils';
import { useSession } from 'next-auth/react';
import { FinanceVerifier } from '@/components/FinanceVerifier';

interface FinanceSummary {
  period: { from: string; to: string };
  sales: {
    count: number; revenue: number; totalCost: number;
    profit: number; profitMargin: string;
    availableProfit: number; combinedAvailable: number;
    grossProfit: number;
    refunded: {
      count: number;
      amount: number;
      cost: number;
    };
    withdrawn: {
      total: number;
      profitOnly: number;
      profitFromCombined: number;
      costFromCombined: number;
    };
    purchases: {
      total: number;
      fromCost: number;
      excess: number;
    };
  };
  cash: {
    balance: number;
    incomeByCategory: Record<string, number>;
    expenseByCategory: Record<string, number>;
    incomeTotal: number; expenseTotal: number;
  };
  byPaymentMethod: {
  id: number;
  name: string;
  affectsCash: boolean;
  sales: { count: number; revenue: number; totalCost: number; profit: number };
  available: number;
  }[];
  fixed: {
  monthlyTotal: number;
  pendingThisMonth: number;
  items: { id: number; name: string; amount: number; paymentDay: number; frequency: string }[];
  };
  freeCash: number;
  breakEven: { dailySalesNeeded: number; monthlyFixed: number; marginPct: string };
  inventory: { atCost: number; atPrice: number };
  comparison: {
  revenue: { current: number; previous: number; pct: string | null };
  profit: { current: number };
  cashBalance: { current: number; previous: number };
  };
  dailyTrend: { day: string; total: number; count: number }[];
  }

interface CashEntry {
  id: number; type: string; category: string;
  amount: number; description: string; recordedAt: string;
  paymentMethod?: { name: string } | null;
  user?: { name: string } | null;
  sale?: { id: number; total: number } | null;
}

interface ProductBreakdown {
  id: number; name: string; barcode: string;
  publicPrice: number; costPrice: number;
  profit: number; margin: string;
  stock: number; minStock: number;
  department: string | null; supplier: string | null;
}

interface PaymentMethod { id: number; name: string; affectsCash?: boolean; }

const CATEGORY_LABELS: Record<string, string> = {
 sales: 'Ventas POS',
 manual_deposit: 'Depósito manual',
 profit_withdrawal: 'Retiro de ganancias',
 profit_cost_withdrawal: 'Retiro (ganancias + costos)',
 operating_expense: 'Gasto operativo',
 purchase: 'Compra mercancía',
 extra_purchase: 'Extras de pedido',
 transfer: 'Transferencia',
 refund: 'Reembolso',
 cash_opening: 'Apertura de caja',
 other: 'Otro',
};

const CATEGORY_ICONS: Record<string, LucideIcon> = {
 sales: ShoppingCart,
 manual_deposit: HandCoins,
 profit_withdrawal: Banknote,
 profit_cost_withdrawal: CreditCard,
 operating_expense: ClipboardList,
 purchase: Package,
 extra_purchase: Plus,
 transfer: ArrowRightLeft,
 refund: Undo2,
 cash_opening: Landmark,
 other: HelpCircle,
};

function CategoryIcon({ cat }: { cat: string }) {
 const Icon = CATEGORY_ICONS[cat] || HelpCircle;
 return <Icon className="h-4 w-4 text-fg-muted" aria-hidden />;
}

// Gráfica de tendencia diaria: SVG inline sin librerías. Línea de ventas
// con área suave y ejes mínimos — para ver el ritmo, no para auditoría.
function DailyTrendChart({ data }: { data: { day: string; total: number; count: number }[] }) {
 const W = 800; const H = 220; const P = { t: 12, r: 12, b: 26, l: 56 };
 const iw = W - P.l - P.r; const ih = H - P.t - P.b;
 const max = Math.max(...data.map((d) => d.total), 1);
 const pts = data.map((d, i) => ({
 x: P.l + (data.length === 1 ? iw / 2 : (i / (data.length - 1)) * iw),
 y: P.t + ih - (d.total / max) * ih,
 d,
 }));
 const line = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
 const area = `${line} L${pts[pts.length - 1].x.toFixed(1)},${P.t + ih} L${pts[0].x.toFixed(1)},${P.t + ih} Z`;
 const fmt = (n: number) => (n >= 1000 ? `$${(n / 1000).toFixed(1)}k` : `$${Math.round(n)}`);
 const yTicks = [0, 0.5, 1].map((f) => ({ y: P.t + ih - f * ih, label: fmt(max * f) }));
 const xEvery = Math.ceil(data.length / 7);
 return (
 <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="Ventas por día">
 {yTicks.map((t, i) => (
 <g key={i}>
 <line x1={P.l} x2={W - P.r} y1={t.y} y2={t.y} className="stroke-line" strokeWidth="1" strokeDasharray={i === 0 ? '' : '4 4'} />
 <text x={P.l - 8} y={t.y + 4} textAnchor="end" className="fill-fg-subtle" fontSize="11">{t.label}</text>
 </g>
 ))}
 <path d={area} className="fill-brand/10" />
 <path d={line} fill="none" className="stroke-brand-strong" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
 {pts.map((p, i) => (
 <g key={i}>
 <circle cx={p.x} cy={p.y} r="3.5" className="fill-brand-strong">
 <title>{`${p.d.day}: ${formatCurrency(p.d.total)} (${p.d.count} ventas)`}</title>
 </circle>
 {i % xEvery === 0 && (
 <text x={p.x} y={H - 8} textAnchor="middle" className="fill-fg-subtle" fontSize="10">
 {p.d.day.slice(5)}
 </text>
 )}
 </g>
 ))}
 </svg>
 );
}

export default function FinancePage() {
 const confirm = useConfirm();
  const { data: session } = useSession();
  const isAdmin = session?.user?.role === 'ADMIN';

  const [summary, setSummary] = useState<FinanceSummary | null>(null);
  const [entries, setEntries] = useState<CashEntry[]>([]);
  const [products, setProducts] = useState<ProductBreakdown[]>([]);
  const [loading, setLoading] = useState(true);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [timeFrom, setTimeFrom] = useState('');
  const [timeTo, setTimeTo] = useState('');
  const [tab, setTab] = useState('resumen');
  const [fixedOpen, setFixedOpen] = useState(false);
  const [fixedItems, setFixedItems] = useState<{ id: number; name: string; amount: number; paymentDay: number; frequency: string; active: boolean }[]>([]);
  const [fxName, setFxName] = useState('');
  const [fxAmount, setFxAmount] = useState('');
  const [fxDay, setFxDay] = useState('1');
  const [fxWeekly, setFxWeekly] = useState(false);
  const [fxSaving, setFxSaving] = useState(false);
  const [entryPage, setEntryPage] = useState(1);
  const [entryHasMore, setEntryHasMore] = useState(false);
  const [entryTotal, setEntryTotal] = useState(0);
  const [entryFilter, setEntryFilter] = useState('all');

  // Product breakdown
  const [productSearch, setProductSearch] = useState('');
  const [productPage, setProductPage] = useState(1);
  const [productHasMore, setProductHasMore] = useState(false);
  const [productTotal, setProductTotal] = useState(0);
  const [productLoading, setProductLoading] = useState(false);
  const [departments, setDepartments] = useState<{ id: number; name: string }[]>([]);
  const [suppliers, setSuppliers] = useState<{ id: number; name: string }[]>([]);
  const [productDeptFilter, setProductDeptFilter] = useState('all');
  const [productSupplierFilter, setProductSupplierFilter] = useState('all');
  const [productActiveFilter, setProductActiveFilter] = useState('all');
  const [productPriceMin, setProductPriceMin] = useState('');
  const [productPriceMax, setProductPriceMax] = useState('');
  const [productCostMin, setProductCostMin] = useState('');
  const [productCostMax, setProductCostMax] = useState('');
  const [productStockMin, setProductStockMin] = useState('');
  const [productStockMax, setProductStockMax] = useState('');
  const [productMinStockMin, setProductMinStockMin] = useState('');
  const [productMinStockMax, setProductMinStockMax] = useState('');

  // Cash dialog
  const [cashDialogOpen, setCashDialogOpen] = useState(false);
  const [cashType, setCashType] = useState('INCOME');
  const [cashCategory, setCashCategory] = useState('');
  const [cashAmount, setCashAmount] = useState('');
  const [cashDesc, setCashDesc] = useState('');
  const [cashPaymentMethod, setCashPaymentMethod] = useState('');
  const [cashRecordedAt, setCashRecordedAt] = useState('');
  const [cashRecordedTime, setCashRecordedTime] = useState('');
  const [cashLoading, setCashLoading] = useState(false);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);

  // CSV export/import + reset
  const [importOpen, setImportOpen] = useState(false);
  const [importCsv, setImportCsv] = useState('');
  const [importLoading, setImportLoading] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetPassword, setResetPassword] = useState('');
  const [resetLoading, setResetLoading] = useState(false);

  // Verificador paso a paso
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [lastVerified, setLastVerified] = useState<{ at: string; userName: string } | null>(null);

  // Comparativo hoy vs ayer (hero del día)
  const [compare, setCompare] = useState<{
  revenue: { today: number; yesterday: number };
  profit: { today: number; yesterday: number };
  } | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);

  const buildDateFilter = useCallback(() => {
    let from = dateFrom;
    let to = dateTo;
    if (from && timeFrom) from = `${from}T${timeFrom}:00`;
    if (to && timeTo) to = `${to}T${timeTo}:00`;
    return { from: from || undefined, to: to || undefined };
  }, [dateFrom, dateTo, timeFrom, timeTo]);

  const fetchSummary = useCallback(async () => {
  const { from, to } = buildDateFilter();
  const params = new URLSearchParams({ action: 'summary' });
  if (from) params.set('from', from);
  if (to) params.set('to', to);

  const res = await fetch(`/api/finance?${params}`);
  if (res.ok) {
  const data = await res.json();
  setSummary(data);
  }
  }, [buildDateFilter]);

  // Gastos fijos: lista para el gestor (el summary ya trae los activos)
  const fetchFixed = useCallback(async () => {
  try {
  const res = await fetch('/api/finance/fixed-expenses');
  if (res.ok) {
  const data = await res.json();
  setFixedItems(data.items || []);
  }
  } catch {
  // best-effort
  }
  }, []);

  const saveFixed = async () => {
  const amount = parseFloat(fxAmount);
  if (!fxName.trim() || !Number.isFinite(amount) || amount <= 0) {
  toast.error('Escribe un nombre y un monto mayor a 0');
  return;
  }
  setFxSaving(true);
  try {
  const res = await fetch('/api/finance/fixed-expenses', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
  name: fxName.trim(),
  amount,
  paymentDay: parseInt(fxDay) || 1,
  frequency: fxWeekly ? 'WEEKLY' : 'MONTHLY',
  }),
  });
  if (!res.ok) {
  const d = await res.json().catch(() => ({}));
  toast.error(d.error || 'Error al guardar');
  return;
  }
  toast.success('Gasto fijo guardado');
  setFxName(''); setFxAmount(''); setFxDay('1'); setFxWeekly(false);
  await fetchFixed();
  fetchSummary();
  } catch {
  toast.error('Error al guardar');
  } finally {
  setFxSaving(false);
  }
  };

  const toggleFixed = async (fx: { id: number; name: string; active: boolean }) => {
  try {
  const res = await fetch('/api/finance/fixed-expenses', {
  method: 'PATCH',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ id: fx.id, active: !fx.active }),
  });
  if (res.ok) {
  toast.success(fx.active ? `"${fx.name}" desactivado` : `"${fx.name}" activado`);
  await fetchFixed();
  fetchSummary();
  } else {
  const d = await res.json().catch(() => ({}));
  toast.error(d.error || 'Error');
  }
  } catch {
  toast.error('Error');
  }
  };

  const deleteFixed = async (fx: { id: number; name: string }) => {
  try {
  const res = await fetch(`/api/finance/fixed-expenses?id=${fx.id}`, { method: 'DELETE' });
  if (res.ok) {
  toast.success(`"${fx.name}" eliminado`);
  await fetchFixed();
  fetchSummary();
  } else {
  const d = await res.json().catch(() => ({}));
  toast.error(d.error || 'Error');
  }
  } catch {
  toast.error('Error');
  }
  };

  // Comparativo "hoy vs ayer" para el hero del día (independiente del filtro)
  const fetchTodayVsYesterday = useCallback(async () => {
  setCompareLoading(true);
  try {
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  const now = new Date();
  const yer = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const q = (from: string) => `action=summary&from=${from}T00:00:00&to=${from}T23:59:59`;
  const [t, y] = await Promise.all([
  fetch(`/api/finance?${q(fmt(now))}`).then((r) => (r.ok ? r.json() : null)),
  fetch(`/api/finance?${q(fmt(yer))}`).then((r) => (r.ok ? r.json() : null)),
  ]);
  if (t && y) {
  setCompare({
  revenue: { today: t.sales?.revenue ?? 0, yesterday: y.sales?.revenue ?? 0 },
  profit: { today: t.sales?.grossProfit ?? 0, yesterday: y.sales?.grossProfit ?? 0 },
  });
  }
  } catch {
  // comparativo es best-effort
  } finally {
  setCompareLoading(false);
  }
  }, []);

  const fetchEntries = useCallback(async (page = 1, append = false) => {
    await Promise.resolve();
    const { from, to } = buildDateFilter();
    const params = new URLSearchParams({
      action: 'cash-entries', page: String(page), limit: '30'
    });
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (entryFilter && entryFilter !== 'all') params.set('type', entryFilter);

    const res = await fetch(`/api/finance?${params}`);
    if (res.ok) {
      const data = await res.json();
      setEntries(prev => append ? [...prev, ...data.entries] : data.entries);
      setEntryHasMore(data.pagination.hasMore);
      setEntryTotal(data.pagination.total);
      setEntryPage(page);
    }
  }, [buildDateFilter, entryFilter]);

  const fetchProducts = useCallback(async (page = 1, append = false, signal?: AbortSignal) => {
    setProductLoading(true);
    try {
      const params = new URLSearchParams({
        action: 'product-breakdown', page: String(page), limit: '50'
      });
      if (productSearch) params.set('q', productSearch);
      if (productDeptFilter && productDeptFilter !== 'all') params.set('departmentId', productDeptFilter);
      if (productSupplierFilter && productSupplierFilter !== 'all') params.set('supplierId', productSupplierFilter);
      if (productActiveFilter && productActiveFilter !== 'all') params.set('active', productActiveFilter);
      if (productPriceMin) params.set('priceMin', productPriceMin);
      if (productPriceMax) params.set('priceMax', productPriceMax);
      if (productCostMin) params.set('costMin', productCostMin);
      if (productCostMax) params.set('costMax', productCostMax);
      if (productStockMin) params.set('stockMin', productStockMin);
      if (productStockMax) params.set('stockMax', productStockMax);
      if (productMinStockMin) params.set('minStockMin', productMinStockMin);
      if (productMinStockMax) params.set('minStockMax', productMinStockMax);

      const res = await fetch(`/api/finance?${params}`, { signal });
      if (!res.ok) throw new Error('Error al cargar productos');
      const data = await res.json();
      setProducts(prev => append ? [...prev, ...data.products] : data.products);
      setProductHasMore(data.pagination.hasMore);
      setProductTotal(data.pagination.total);
      setProductPage(page);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        toast.error('Error al cargar productos');
      }
    } finally {
      if (!signal?.aborted) setProductLoading(false);
    }
  }, [productSearch, productDeptFilter, productSupplierFilter, productActiveFilter,
      productPriceMin, productPriceMax, productCostMin, productCostMax,
      productStockMin, productStockMax, productMinStockMin, productMinStockMax]);

  useEffect(() => {
    Promise.all([
      fetch('/api/payment-methods').then(r => r.json()).then((data: PaymentMethod[]) => {
        if (Array.isArray(data)) setPaymentMethods(data);
      }),
      fetch('/api/departments').then(r => r.json()).then((data: { id: number; name: string }[]) => {
        if (Array.isArray(data)) setDepartments(data.filter(d => d));
      }),
      fetch('/api/suppliers').then(r => r.json()).then((data: { id: number; name: string }[]) => {
        if (Array.isArray(data)) setSuppliers(data.filter(d => d));
      }),
      fetch('/api/finance/verify').then(r => r.json()).then((data: { verified: { at: string; userName: string } | null }) => {
        if (data?.verified && typeof data.verified.at === 'string') setLastVerified(data.verified);
      }).catch(() => {}),
    ]);
    fetchTodayVsYesterday();
    }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      await Promise.resolve();
      if (!active) return;
      setLoading(true);
      const requests: Promise<void>[] = [fetchSummary()];
      if (tab === 'historial') requests.push(fetchEntries(1, false));
      await Promise.all(requests).catch(() => {});
      if (active) setLoading(false);
    };
    load();
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateFrom, dateTo, timeFrom, timeTo, tab]);

  useEffect(() => {
    if (tab !== 'historial') return;
    const timer = setTimeout(() => fetchEntries(1, false), 0);
    return () => clearTimeout(timer);
    // The date and tab changes are loaded by the effect above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryFilter]);

  useEffect(() => {
    if (tab !== 'productos') return;

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setProducts([]);
      setProductPage(1);
      fetchProducts(1, false, controller.signal);
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productSearch, productDeptFilter, productSupplierFilter, productActiveFilter,
      productPriceMin, productPriceMax, productCostMin, productCostMax,
      productStockMin, productStockMax, productMinStockMin, productMinStockMax, tab]);

  const handleRefresh = () => {
    setLoading(true);
    Promise.all([
      fetchSummary(),
      tab === 'historial' ? fetchEntries(1, false) : Promise.resolve(),
      tab === 'productos' ? fetchProducts(productPage, false) : Promise.resolve(),
    ]).catch(() => {}).finally(() => setLoading(false));
  };

  const handleCashSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCashLoading(true);
    try {
      let recordedAt: string | undefined;
      if (cashRecordedAt) {
        recordedAt = cashRecordedAt;
        if (cashRecordedTime) recordedAt += `T${cashRecordedTime}:00`;
        else recordedAt += 'T12:00:00';
      }

      const res = await fetch('/api/finance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: cashType,
          category: cashCategory,
          amount: parseFloat(cashAmount),
          description: cashDesc,
          paymentMethodId: cashPaymentMethod === '__none__' || !cashPaymentMethod ? undefined : cashPaymentMethod,
          recordedAt,
        }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Error al registrar');
      }

      toast.success(
        cashType === 'INCOME' ? ' Ingreso registrado' :
        cashType === 'EXPENSE' ? ' Egreso registrado' : ' Transferencia registrada'
      );
      setCashDialogOpen(false);
      setCashAmount('');
      setCashDesc('');
      setCashCategory('');
      setCashRecordedAt('');
      setCashRecordedTime('');
      handleRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error');
    } finally {
      setCashLoading(false);
    }
  };

  const openCashDialog = (type: string) => {
    setCashType(type);
    setCashCategory(type === 'EXPENSE' ? 'profit_withdrawal' : 'manual_deposit');
    setCashDialogOpen(true);
  };

  const refreshAll = () => {
    setLoading(true);
    Promise.all([
      fetchSummary(),
      tab === 'historial' ? fetchEntries(1, false) : Promise.resolve(),
      tab === 'productos' ? fetchProducts(productPage, false) : Promise.resolve(),
    ]).catch(() => {}).finally(() => setLoading(false));
  };

  const handleExportCsv = async () => {
    try {
      const res = await fetch('/api/finance/csv');
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || 'Error al exportar CSV');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'finanzas.csv';
      a.click();
      URL.revokeObjectURL(url);
      toast.success('CSV exportado');
    } catch {
      toast.error('Error al exportar CSV');
    }
  };

  const handleImportCsv = async () => {
    if (!importCsv.trim()) {
      toast.error('Pega o carga un archivo CSV primero');
      return;
    }
    setImportLoading(true);
    try {
      const res = await fetch('/api/finance/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ csv: importCsv }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Error al importar CSV');
        return;
      }
      toast.success(data.message);
      if (data.errors && data.errors.length > 0) {
        const preview = data.errors.slice(0, 3).map((e: { row: number; reason: string }) => `#${e.row}: ${e.reason}`).join(' · ');
        toast.error(`Filas con error: ${preview}${data.errors.length > 3 ? ' …' : ''}`);
      }
      setImportOpen(false);
      setImportCsv('');
      refreshAll();
    } catch {
      toast.error('Error al importar CSV');
    } finally {
      setImportLoading(false);
    }
  };

  const handleResetFinance = async () => {
    if (!resetPassword) {
      toast.error('Ingresa la contraseña de administrador');
      return;
    }
    if (!(await confirm({
     title: '¿Reiniciar las finanzas?',
     body: 'Se eliminarán TODAS las ventas, reembolsos y registros de caja (ingresos, egresos y transferencias). Los productos, lotes y stock no se tocan. Esta acción no se puede deshacer.',
     confirmLabel: 'Reiniciar finanzas',
     destructive: true,
    }))) return;
    setResetLoading(true);
    try {
      const res = await fetch('/api/finance/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: resetPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Error al reiniciar finanzas');
        return;
      }
      toast.success(data.message);
      setResetOpen(false);
      setResetPassword('');
      refreshAll();
    } catch {
      toast.error('Error al reiniciar finanzas');
    } finally {
      setResetLoading(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-fg-subtle">
        <Landmark className="h-16 w-16 mb-4 text-ink-200" />
        <h2 className="text-xl font-semibold text-fg-muted mb-2">Acceso Restringido</h2>
        <p className="text-sm">Solo los administradores pueden acceder a Finanzas.</p>
      </div>
    );
  }

  const CATEGORY_OPTIONS = {
    INCOME: [
      { value: 'manual_deposit', label: ' Depósito manual' },
      { value: 'other', label: ' Otro ingreso' },
    ],
    EXPENSE: [
      { value: 'profit_withdrawal', label: ' Retiro de ganancias' },
      { value: 'profit_cost_withdrawal', label: ' Retiro (ganancias + costos)' },
      { value: 'operating_expense', label: ' Gasto operativo' },
      { value: 'purchase', label: ' Compra mercancía' },
      { value: 'other', label: ' Otro' },
    ],
    TRANSFER: [
      { value: 'transfer', label: ' Transferencia' },
    ],
  };

  return (
  <div className="space-y-6">
  {/* ── Hero: ¿cómo va el día? ── */}
  {compare && (
  <div className="rounded-2xl border border-line bg-surface p-5 shadow-card">
  <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
  <div>
  <p className="text-sm font-medium text-fg-muted">Hoy · ganancia bruta</p>
  <p className="font-mono text-figure font-semibold tracking-tight text-fg tabular-nums">
  {formatCurrency(compare.profit.today)}
  
  </p>
  </div>
  <div className="grid grid-cols-2 gap-4 sm:gap-6">
  <div className="rounded-xl border border-line bg-surface-3/60 px-4 py-3">
  <p className="text-xs font-medium text-fg-muted">Venta de hoy</p>
  <p className="text-xl font-semibold">{formatCurrency(compare.revenue.today)}</p>
  <p className="mt-0.5 text-small text-fg-subtle">
  {compare.revenue.yesterday > 0 ? (
  <>
  ayer {formatCurrency(compare.revenue.yesterday)}{' '}
  <span className={compare.revenue.today >= compare.revenue.yesterday ? 'text-ok-700 dark:text-ok-700 font-semibold' : 'text-danger-700 dark:text-danger-700 font-semibold'}>
  {compare.revenue.today >= compare.revenue.yesterday ? '▲' : '▼'}{' '}
  {Math.abs(Math.round((compare.revenue.today / Math.max(1, compare.revenue.yesterday) - 1) * 100))}%
  </span>
  </>
  ) : 'sin ventas ayer'}
  </p>
  </div>
  <div className="rounded-xl border border-line bg-surface-3/60 px-4 py-3">
  <p className="text-xs font-medium text-fg-muted">Ganancia de hoy</p>
  <p className="text-xl font-semibold">{formatCurrency(compare.profit.today)}</p>
  <p className="mt-0.5 text-small text-fg-subtle">
  {compare.profit.yesterday > 0 ? (
  <>
  ayer {formatCurrency(compare.profit.yesterday)}{' '}
  <span className={compare.profit.today >= compare.profit.yesterday ? 'text-ok-700 dark:text-ok-700 font-semibold' : 'text-danger-700 dark:text-danger-700 font-semibold'}>
  {compare.profit.today >= compare.profit.yesterday ? '▲' : '▼'}{' '}
  {Math.abs(Math.round((compare.profit.today / Math.max(1, compare.profit.yesterday) - 1) * 100))}%
  </span>
  </>
  ) : 'sin ganancia ayer'}
  </p>
  </div>
  </div>
  </div>
  </div>
  )}

  {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-h1 font-semibold tracking-tight text-fg"> Finanzas</h2>
          <p className="text-sm text-fg-muted mt-1">Control de caja, ventas, ganancias y desglose de productos</p>
        </div>
        <div className="flex-col flex gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            {isAdmin && (
              <Button
                variant="outline"
                onClick={() => setVerifyOpen(true)}
                disabled={!summary || loading}
                title="Revisar los cálculos de finanzas paso a paso"
              >
                <ListChecks className="mr-2 h-4 w-4" />
                Verificar
              </Button>
            )}
            <Button variant="outline" onClick={handleExportCsv} title="Exportar finanzas a CSV">
              <Download className="mr-2 h-4 w-4" />
              CSV
            </Button>
            <Button variant="outline" onClick={() => setImportOpen(true)} title="Importar registros desde CSV">
              <Upload className="mr-2 h-4 w-4" />
              Importar
            </Button>
            <Button variant="outline" className="border-danger-300 text-danger-700 hover:bg-danger-50" onClick={() => setResetOpen(true)} title="Reiniciar finanzas (requiere contraseña admin)">
              <RotateCcw className="mr-2 h-4 w-4" />
              Reiniciar
            </Button>
            <Button onClick={() => openCashDialog('INCOME')} className="bg-primary hover:bg-primary/90/90">
              <ArrowUpFromLine className="mr-2 h-4 w-4" />
              Ingreso
            </Button>
            <Button onClick={() => openCashDialog('EXPENSE')} className="bg-danger-600 hover:bg-danger-600/90">
              <ArrowDownToLine className="mr-2 h-4 w-4" />
              Egreso
            </Button>
            <Button variant="outline" size="icon" aria-label="Actualizar finanzas" title="Actualizar finanzas" onClick={refreshAll} disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </Button>
          </div>
          {lastVerified && (
            <p className="text-xs text-fg-subtle">
              Última verificación registrada: {new Date(lastVerified.at).toLocaleString()} · por {lastVerified.userName}
            </p>
          )}
        </div>
      </div>

      {/* Date + Time filter */}
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label className="text-xs text-fg-muted">Desde</Label>
          <div className="flex gap-1">
            <Input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)}
              className="w-36 border-line bg-canvas text-fg" />
            <Input type="time" value={timeFrom} onChange={e => setTimeFrom(e.target.value)}
              className="w-28 border-line bg-canvas text-fg" />
          </div>
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-fg-muted">Hasta</Label>
          <div className="flex gap-1">
            <Input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)}
              className="w-36 border-line bg-canvas text-fg" />
            <Input type="time" value={timeTo} onChange={e => setTimeTo(e.target.value)}
              className="w-28 border-line bg-canvas text-fg" />
          </div>
        </div>
        <Clock className="h-4 w-4 text-fg-subtle mb-2" />
      </div>

      {/* Summary Cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card className="border-line bg-surface">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-fg-muted">Ventas</CardTitle>
            <TrendingUp className="h-4 w-4 text-brand" />
          </CardHeader>
          <CardContent>
            <div className="text-h1 font-semibold tracking-tight text-fg">
            {summary ? formatCurrency(summary.sales.revenue) : '—'}
            </div>
            <p className="text-xs text-fg-subtle mt-1">
            {summary ? `${summary.sales.count} transacciones` : ''}
            {summary?.comparison?.revenue?.pct && (
            <span className={`ml-2 font-medium ${parseFloat(summary.comparison.revenue.pct) >= 0 ? 'text-brand' : 'text-danger-700'}`}>
            {parseFloat(summary.comparison.revenue.pct) >= 0 ? '▲' : '▼'} {Math.abs(parseFloat(summary.comparison.revenue.pct))}% vs anterior
            </span>
            )}
            {summary && summary.sales.refunded?.amount > 0 && (
            <span className="ml-2 text-danger-700">
            (Reembolsado: {formatCurrency(summary.sales.refunded.amount)})
            </span>
            )}
            </p>
          </CardContent>
        </Card>

        <Card className="border-line bg-surface">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-fg-muted">Ganancia Neta</CardTitle>
            <DollarSign className="h-4 w-4 text-brand" />
          </CardHeader>
          <CardContent>
            <div className="text-h1 font-semibold tracking-tight text-brand">
              {summary ? formatCurrency(summary.sales.profit) : '—'}
            </div>
            <p className="text-xs text-fg-subtle mt-1">
              Margen: {summary ? `${summary.sales.profitMargin}%` : '—'}
              {summary && summary.sales.purchases?.excess > 0 && (
                <span className="ml-2 text-danger-700">
                  (Nota excedió el costo: -{formatCurrency(summary.sales.purchases.excess)})
                </span>
              )}
              {summary && summary.sales.withdrawn?.total > 0 && (
                <span className="ml-2 text-warn-700">
                  (Retirado: {formatCurrency(summary.sales.withdrawn.total)})
                </span>
              )}
            </p>
          </CardContent>
        </Card>

        <Card className="border-line bg-surface">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-fg-muted">Costo Total</CardTitle>
            <TrendingDown className="h-4 w-4 text-danger-700" />
          </CardHeader>
          <CardContent>
            <div className="text-h1 font-semibold tracking-tight text-danger-700">
              {summary ? formatCurrency(summary.sales.totalCost - (summary.sales.purchases?.fromCost || 0)) : '—'}
            </div>
            <p className="text-xs text-fg-subtle mt-1">
              Costo de productos vendidos
              {summary && summary.sales.purchases?.fromCost > 0 && (
                <span className="text-danger-700">
                  {' '}− nota pagada ({formatCurrency(summary.sales.purchases.fromCost)})
                </span>
              )}
              {summary && summary.sales.purchases?.excess > 0 && (
                <span className="text-danger-700">
                  {' '}(excedente de la nota: -{formatCurrency(summary.sales.purchases.excess)} en ganancias)
                </span>
              )}
            </p>
          </CardContent>
        </Card>

        <Card className="border-line bg-surface">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-medium text-fg-muted">Caja Fuerte</CardTitle>
        <Wallet className="h-4 w-4 text-warn-700" />
        </CardHeader>
        <CardContent>
        <div className={`text-h1 font-semibold tracking-tight ${(summary?.cash.balance ?? 0) >= 0 ? 'text-warn-700' : 'text-danger-700'}`}>
        {summary ? formatCurrency(summary.cash.balance) : '—'}
        </div>
        <div className="flex gap-3 text-xs text-fg-subtle mt-1">
        <span className="text-brand">+{formatCurrency(summary?.cash.incomeTotal || 0)}</span>
        <span className="text-danger-700">-{formatCurrency(summary?.cash.expenseTotal || 0)}</span>
        </div>
        </CardContent>
        </Card>

        <Card className="border-line bg-surface">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-medium text-fg-muted">Te queda para gastar</CardTitle>
        <Landmark className="h-4 w-4 text-brand" />
        </CardHeader>
        <CardContent>
        <div className={`text-h1 font-semibold tracking-tight ${(summary?.freeCash ?? 0) >= 0 ? 'text-brand' : 'text-danger-700'}`}>
        {summary ? formatCurrency(summary.freeCash) : '—'}
        </div>
        <p className="text-xs text-fg-subtle mt-1">
        Caja − gastos fijos pendientes del mes
        {summary && summary.fixed?.pendingThisMonth > 0 && (
        <span className="text-warn-700"> ({formatCurrency(summary.fixed.pendingThisMonth)} por pagar)</span>
        )}
        </p>
        </CardContent>
        </Card>

        <Card className="border-line bg-surface">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-medium text-fg-muted">Para no perder</CardTitle>
        <TrendingUp className="h-4 w-4 text-info-700" />
        </CardHeader>
        <CardContent>
        <div className="text-h1 font-semibold tracking-tight text-fg">
        {summary && summary.breakEven?.dailySalesNeeded > 0 ? formatCurrency(summary.breakEven.dailySalesNeeded) : '—'}
        </div>
        <p className="text-xs text-fg-subtle mt-1">
        {summary && summary.breakEven?.dailySalesNeeded > 0
        ? `Vende al día esto para cubrir ${formatCurrency(summary.breakEven.monthlyFixed)} de gastos fijos (margen ${summary.breakEven.marginPct}%)`
        : 'Registra gastos fijos para verlo'}
        </p>
        </CardContent>
        </Card>

        <Card className="border-line bg-surface">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-medium text-fg-muted">Dinero en mercancía</CardTitle>
        <Package className="h-4 w-4 text-warn-700" />
        </CardHeader>
        <CardContent>
        <div className="text-h1 font-semibold tracking-tight text-fg">
        {summary ? formatCurrency(summary.inventory?.atCost || 0) : '—'}
        </div>
        <p className="text-xs text-fg-subtle mt-1">
        {summary && summary.inventory?.atPrice > summary.inventory?.atCost
        ? `${formatCurrency(summary.inventory.atPrice)} si vendes todo`
        : 'En el estante (a costo)'}
        </p>
        </CardContent>
        </Card>
      </div>

      {/* Payment method breakdown */}
      {summary && summary.byPaymentMethod && summary.byPaymentMethod.length > 0 && (
        <div>
          <h3 className="mb-3 text-sm font-semibold text-fg-muted flex items-center gap-2">
            <Wallet className="h-4 w-4 text-warn-700" />
            Apartados por método de pago
            <span className="text-xs font-normal text-fg-subtle">
              (cada método con sus ventas, costo, ganancia y disponible)
            </span>
          </h3>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {summary.byPaymentMethod.map((pm) => (
              <Card key={pm.id} className="border-line bg-surface">
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center justify-between text-sm font-semibold text-fg">
                    <span>{pm.name}</span>
                    {pm.affectsCash ? (
                      <Badge variant="outline" className="text-caption border-warn-300 text-warn-700">Afecta caja</Badge>
                    ) : (
                      <Badge variant="outline" className="text-caption border-line-strong text-fg-muted">No afecta caja</Badge>
                    )}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <div className="flex justify-between items-center">
                    <span className="text-fg-muted">Ventas</span>
                    <span className="font-semibold text-fg">{formatCurrency(pm.sales.revenue)}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-fg-muted">Costo total</span>
                    <span className="font-semibold text-danger-700">{formatCurrency(pm.sales.totalCost)}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-fg-muted">Ganancia neta</span>
                    <span className="font-semibold text-brand">{formatCurrency(pm.sales.profit)}</span>
                  </div>
                  <Separator className="bg-ink-100" />
                  <div className="flex justify-between items-center">
                    <span className="text-fg-muted">Disponible</span>
                    <span className={`font-semibold ${pm.available >= 0 ? 'text-warn-700' : 'text-danger-700'}`}>
                      {formatCurrency(pm.available)}
                    </span>
                  </div>
                  <p className="text-caption text-fg-subtle">
                    {pm.sales.count} ventas · disponible = ingresos − egresos de este método
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* Gastos fijos: gestión rápida desde el resumen */}
 {summary && (
 <Card className="border-line bg-surface">
 <CardHeader className="flex flex-row items-center justify-between pb-2">
 <CardTitle className="text-sm font-semibold text-fg flex items-center gap-2">
  Gastos fijos del mes
 <Badge variant="outline" className="text-caption border-line-strong text-fg-muted">
 {formatCurrency(summary.fixed?.monthlyTotal || 0)}
 </Badge>
 </CardTitle>
 <Button variant="outline" size="sm" className="border-line-strong text-fg-muted" onClick={() => { setFixedOpen(true); fetchFixed(); }}>
 Administrar
 </Button>
 </CardHeader>
 <CardContent>
 {summary.fixed?.items?.length ? (
 <div className="flex flex-wrap gap-2">
 {summary.fixed.items.map((fx) => (
 <Badge key={fx.id} variant="outline" className="border-line text-fg">
 {fx.name}: {formatCurrency(fx.amount)}
 {fx.frequency === 'MONTHLY' ? ` · día ${fx.paymentDay}` : ' · semanal'}
 </Badge>
 ))}
 </div>
 ) : (
 <p className="text-xs text-fg-subtle">
 Sin gastos fijos. Agrega renta, luz, sueldo… y el sistema calcula cuánto puedes gastar sin quedar corto.
 </p>
 )}
 </CardContent>
 </Card>
 )}

 {/* Tabs */}
      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <TabsList className="bg-ink-100 border border-line">
          <TabsTrigger value="resumen" className="data-[state=active]:bg-surface data-[state=active]:shadow-sm"> Resumen</TabsTrigger>
          <TabsTrigger value="historial" className="data-[state=active]:bg-surface data-[state=active]:shadow-sm"> Historial</TabsTrigger>
          <TabsTrigger value="productos" className="data-[state=active]:bg-surface data-[state=active]:shadow-sm"> Desgloce Productos</TabsTrigger>
        </TabsList>

        <TabsContent value="resumen" className="space-y-4">
 {summary && summary.dailyTrend && summary.dailyTrend.length >= 2 && (
 <Card className="border-line bg-surface">
 <CardHeader className="pb-2">
 <CardTitle className="text-sm font-semibold text-fg">Ventas por día</CardTitle>
 </CardHeader>
 <CardContent>
 <DailyTrendChart data={summary.dailyTrend} />
 </CardContent>
 </Card>
 )}

          {summary && (
            <div className="grid gap-4 md:grid-cols-2">
              {/* Cash Flow */}
              <Card className="border-line bg-surface">
                <CardHeader>
                  <CardTitle className="text-sm font-semibold text-fg">Flujo de Caja</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-xs font-medium text-fg-subtle">Ingresos</p>
                  {Object.entries(summary.cash.incomeByCategory).map(([cat, amt]) => (
                    <div key={cat} className="flex justify-between items-center">
                      <span className="flex items-center gap-2 text-sm">
                        <CategoryIcon cat={cat} />
                        <span className="text-fg-muted">{CATEGORY_LABELS[cat] || cat}</span>
                      </span>
                      <span className="font-semibold text-brand">+{formatCurrency(amt)}</span>
                    </div>
                  ))}
                  <Separator className="bg-ink-100" />
                  <p className="text-xs font-medium text-fg-subtle">Egresos</p>
                  {Object.entries(summary.cash.expenseByCategory).map(([cat, amt]) => (
                    <div key={cat} className="flex justify-between items-center">
                      <span className="flex items-center gap-2 text-sm">
                        <CategoryIcon cat={cat} />
                        <span className="text-fg-muted">{CATEGORY_LABELS[cat] || cat}</span>
                      </span>
                      <span className="font-semibold text-danger-700">-{formatCurrency(amt)}</span>
                    </div>
                  ))}
                  <Separator className="bg-ink-100" />
                  <div className="flex justify-between items-center pt-1">
                    <span className="flex items-center gap-2 text-sm text-warn-700">
                      <Wallet className="h-4 w-4" /> Balance
                    </span>
                    <span className={`font-semibold text-lg ${summary.cash.balance >= 0 ? 'text-warn-700' : 'text-danger-700'}`}>
                      {formatCurrency(summary.cash.balance)}
                    </span>
                  </div>
                </CardContent>
              </Card>

              {/* Profitability */}
              <Card className="border-line bg-surface">
                <CardHeader>
                  <CardTitle className="text-sm font-semibold text-fg">Rentabilidad</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-fg-muted">Ingreso bruto por ventas</span>
                    <span className="font-semibold text-fg">{formatCurrency(summary.sales.revenue)}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-fg-muted">Costo de productos</span>
                    <span className="font-semibold text-danger-700">{formatCurrency(summary.sales.totalCost)}</span>
                  </div>
                  <Separator className="bg-ink-100" />
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-fg font-medium">Ganancia bruta</span>
                    <span className="font-semibold text-brand">{formatCurrency(summary.sales.grossProfit)}</span>
                  </div>
                  
                  {/* Withdrawals breakdown */}
                  {summary.sales.withdrawn?.total > 0 && (
                    <>
                      <Separator className="bg-ink-100" />
                      <p className="text-xs font-medium text-warn-700">Retirado de caja</p>
                      {summary.sales.withdrawn.profitOnly > 0 && (
                        <div className="flex justify-between items-center">
                          <span className="flex items-center gap-1 text-sm text-fg-muted">
                             Solo ganancias
                          </span>
                          <span className="font-semibold text-warn-700">-{formatCurrency(summary.sales.withdrawn.profitOnly)}</span>
                        </div>
                      )}
                      {summary.sales.withdrawn.profitFromCombined > 0 && (
                        <div className="flex justify-between items-center">
                          <span className="flex items-center gap-1 text-sm text-fg-muted">
                             De ganancias (retiro mixto)
                          </span>
                          <span className="font-semibold text-warn-700">-{formatCurrency(summary.sales.withdrawn.profitFromCombined)}</span>
                        </div>
                      )}
                      {summary.sales.withdrawn.costFromCombined > 0 && (
                        <div className="flex justify-between items-center">
                          <span className="flex items-center gap-1 text-sm text-fg-muted">
                             De costos (retiro mixto)
                          </span>
                          <span className="font-semibold text-warn-700">-{formatCurrency(summary.sales.withdrawn.costFromCombined)}</span>
                        </div>
                      )}
                    </>
                  )}
                  
                  <Separator className="bg-ink-100" />
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-fg font-medium">Ganancia neta (disponible)</span>
                    <span className="font-semibold text-lg text-brand">{formatCurrency(summary.sales.profit)}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-fg-muted">Margen sobre efectivo</span>
                    <Badge variant="default" className="bg-brand/15 text-brand-strong">{summary.sales.profitMargin}%</Badge>
                  </div>
                  <Separator className="bg-ink-100" />
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-fg-muted"> Ganancias disponibles para retiro</span>
                    <span className="font-semibold text-brand">{formatCurrency(summary.sales.availableProfit)}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-fg-muted"> Ganancias + Costos disponibles</span>
                    <span className="font-semibold text-warn-700">{formatCurrency(summary.sales.combinedAvailable)}</span>
                  </div>
                  <p className="text-xs text-fg-subtle mt-2">
                    Al retirar dinero, elige si lo sacas de <strong>ganancias</strong> o de <strong>ganancias + costos</strong>.
                    La ganancia neta se reduce automáticamente.
                  </p>
                </CardContent>
              </Card>
            </div>
          )}
        </TabsContent>

        <TabsContent value="historial">
          <Card className="border-line bg-surface">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-sm font-semibold text-fg">Movimientos de Caja</CardTitle>
                <div className="flex items-center gap-2">
                  <Select value={entryFilter} onValueChange={setEntryFilter}>
                    <SelectTrigger className="w-36 border-line bg-canvas text-fg h-8 text-xs">
                      <SelectValue placeholder="Todos" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Todos</SelectItem>
                      <SelectItem value="INCOME">Ingresos</SelectItem>
                      <SelectItem value="EXPENSE">Egresos</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {entries.length === 0 && !loading ? (
                <div className="py-12 text-center text-fg-subtle">
                  <Wallet className="mx-auto h-8 w-8 mb-2" />
                  <p className="text-sm">No hay movimientos registrados</p>
                </div>
              ) : (
                <div className="divide-y divide-line">
                  {entries.map((entry) => (
                    <div key={entry.id} className="flex items-center justify-between px-4 py-3 hover:bg-line/30">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                          entry.type === 'INCOME' ? 'bg-brand/15 text-brand-strong' : 'bg-danger-100 text-danger-700'
                        }`}>
                          {entry.type === 'INCOME' ? <ArrowUpFromLine className="h-4 w-4" /> : <ArrowDownToLine className="h-4 w-4" />}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-fg truncate flex items-center gap-1">
                            <CategoryIcon cat={entry.category} />
                            {entry.description || CATEGORY_LABELS[entry.category] || (entry.type === 'INCOME' ? 'Ingreso' : 'Egreso')}
                          </p>
                          <div className="flex items-center gap-2 text-xs text-fg-subtle">
                            <span>{new Date(entry.recordedAt).toLocaleString('es-MX')}</span>
                            {entry.paymentMethod && <span>· {entry.paymentMethod.name}</span>}
                            {entry.user && <span>· {entry.user.name}</span>}
                            {entry.sale && <span>· Venta #{entry.sale.id}</span>}
                            <Badge variant="outline" className="text-caption border-line-strong text-fg-muted">
                              {CATEGORY_LABELS[entry.category] || entry.category}
                            </Badge>
                          </div>
                        </div>
                      </div>
                      <span className={`shrink-0 text-sm font-semibold ${
                        entry.type === 'INCOME' ? 'text-brand' : 'text-danger-700'
                      }`}>
                        {entry.type === 'INCOME' ? '+' : '-'}{formatCurrency(entry.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {entryHasMore && (
                <div className="border-t border-line px-4 py-3 text-center">
                  <Button variant="outline" size="sm" onClick={() => fetchEntries(entryPage + 1, true)}
                    className="border-line-strong text-fg-muted">
                    Cargar más ({entryTotal - entries.length} restantes)
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="productos">
          <Card className="border-line bg-surface">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-sm font-semibold text-fg">
                  Desgloce de Productos
                  <span className="ml-2 text-xs font-normal text-fg-subtle">({productTotal} productos)</span>
                </CardTitle>
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
                  <Input placeholder="Buscar..." value={productSearch}
                    onChange={e => setProductSearch(e.target.value)}
                    className="w-44 pl-8 h-8 text-xs border-line bg-canvas text-fg" />
                </div>
              </div>
              {/* Filters: depto, proveedor, estado, precio, costo, stock, stock minimo */}
              <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
                <Select value={productDeptFilter} onValueChange={setProductDeptFilter}>
                  <SelectTrigger className="h-8 text-xs border-line bg-canvas text-fg">
                    <SelectValue placeholder="Depto" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos los deptos.</SelectItem>
                    {departments.map(d => (
                      <SelectItem key={d.id} value={String(d.id)}>{d.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={productSupplierFilter} onValueChange={setProductSupplierFilter}>
                  <SelectTrigger className="h-8 text-xs border-line bg-canvas text-fg">
                    <SelectValue placeholder="Proveedor" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos los prov.</SelectItem>
                    {suppliers.map(s => (
                      <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={productActiveFilter} onValueChange={setProductActiveFilter}>
                  <SelectTrigger className="h-8 text-xs border-line bg-canvas text-fg">
                    <SelectValue placeholder="Estado" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Activos e inactivos</SelectItem>
                    <SelectItem value="true">Solo activos</SelectItem>
                    <SelectItem value="false">Solo inactivos</SelectItem>
                  </SelectContent>
                </Select>
                <div className="flex items-center gap-1">
                  <Input type="number" placeholder="Precio mín" value={productPriceMin}
                    onChange={e => setProductPriceMin(e.target.value)} className="h-8 text-xs border-line bg-canvas text-fg" />
                  <Input type="number" placeholder="máx" value={productPriceMax}
                    onChange={e => setProductPriceMax(e.target.value)} className="h-8 text-xs border-line bg-canvas text-fg" />
                </div>
                <div className="flex items-center gap-1">
                  <Input type="number" placeholder="Costo mín" value={productCostMin}
                    onChange={e => setProductCostMin(e.target.value)} className="h-8 text-xs border-line bg-canvas text-fg" />
                  <Input type="number" placeholder="máx" value={productCostMax}
                    onChange={e => setProductCostMax(e.target.value)} className="h-8 text-xs border-line bg-canvas text-fg" />
                </div>
                <div className="flex items-center gap-1">
                  <Input type="number" placeholder="Stock mín" value={productStockMin}
                    onChange={e => setProductStockMin(e.target.value)} className="h-8 text-xs border-line bg-canvas text-fg" />
                  <Input type="number" placeholder="máx" value={productStockMax}
                    onChange={e => setProductStockMax(e.target.value)} className="h-8 text-xs border-line bg-canvas text-fg" />
                </div>
                <div className="flex items-center gap-1">
                  <Input type="number" placeholder="MinStock mín" value={productMinStockMin}
                    onChange={e => setProductMinStockMin(e.target.value)} className="h-8 text-xs border-line bg-canvas text-fg" />
                  <Input type="number" placeholder="máx" value={productMinStockMax}
                    onChange={e => setProductMinStockMax(e.target.value)} className="h-8 text-xs border-line bg-canvas text-fg" />
                </div>
                <Button variant="outline" size="sm"
                  onClick={() => {
                    setProductDeptFilter('all'); setProductSupplierFilter('all'); setProductActiveFilter('all');
                    setProductPriceMin(''); setProductPriceMax(''); setProductCostMin(''); setProductCostMax('');
                    setProductStockMin(''); setProductStockMax(''); setProductMinStockMin(''); setProductMinStockMax('');
                    setProductSearch('');
                  }}
                  className="h-8 border-line-strong text-fg-muted text-xs">
                  Limpiar
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {productLoading ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="h-6 w-6 animate-spin text-brand" />
                </div>
              ) : products.length === 0 ? (
                <div className="py-12 text-center text-fg-subtle">
                  <Package className="mx-auto h-8 w-8 mb-2" />
                  <p className="text-sm">No hay productos</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-line bg-surface/80">
                        <th className="px-4 py-2.5 text-xs font-medium text-fg-muted">Producto</th>
                        <th className="px-3 py-2.5 text-xs font-medium text-fg-muted">Precio Público</th>
                        <th className="px-3 py-2.5 text-xs font-medium text-fg-muted">Costo Prov.</th>
                        <th className="px-3 py-2.5 text-xs font-medium text-fg-muted">Ganancia</th>
                        <th className="px-3 py-2.5 text-xs font-medium text-fg-muted">Margen</th>
                        <th className="px-3 py-2.5 text-xs font-medium text-fg-muted">Stock</th>
                        <th className="px-3 py-2.5 text-xs font-medium text-fg-muted">Stock mín.</th>
                        <th className="px-3 py-2.5 text-xs font-medium text-fg-muted">Depto</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-surface-2">
                      {products.map((p) => (
                        <tr key={p.id} className="hover:bg-line/30">
                          <td className="px-4 py-2.5">
                            <p className="text-fg font-medium truncate max-w-[250px]">{p.name}</p>
                            {p.barcode && <p className="text-caption text-fg-subtle font-mono">{p.barcode}</p>}
                          </td>
                          <td className="px-3 py-2.5 text-fg font-mono">{formatCurrency(p.publicPrice)}</td>
                          <td className="px-3 py-2.5 text-danger-700 font-mono">{formatCurrency(p.costPrice)}</td>
                          <td className={`px-3 py-2.5 font-mono font-semibold ${p.profit >= 0 ? 'text-brand' : 'text-danger-700'}`}>
                            {formatCurrency(p.profit)}
                          </td>
                          <td className="px-3 py-2.5">
                            <Badge variant={parseFloat(p.margin) >= 20 ? 'default' : 'secondary'}
                              className={parseFloat(p.margin) >= 20 ? 'bg-brand/15 text-brand-strong' : 'bg-warn-100 text-warn-700'}>
                              {p.margin}%
                            </Badge>
                          </td>
                          <td className="px-3 py-2.5">
                            <Badge variant={p.stock <= 0 ? 'destructive' : 'outline'}
                              className={p.stock > 0 ? 'border-line-strong text-fg-muted' : ''}>
                              {p.stock}
                            </Badge>
                          </td>
                          <td className="px-3 py-2.5">
                            <Badge variant={p.stock <= p.minStock ? 'destructive' : 'outline'}
                              className={p.stock > p.minStock ? 'border-line-strong text-fg-muted' : ''}>
                              {p.minStock}
                            </Badge>
                          </td>
                          <td className="px-3 py-2.5 text-xs text-fg-muted">{p.department || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {productHasMore && (
                <div className="border-t border-line px-4 py-3 text-center">
                  <Button variant="outline" size="sm" onClick={() => fetchProducts(productPage + 1, true)}
                    className="border-line-strong text-fg-muted">
                    Cargar más ({productTotal - products.length} restantes)
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Fixed Expenses Manager Dialog */}
 <Dialog open={fixedOpen} onOpenChange={setFixedOpen}>
 <DialogContent className="sm:max-w-lg">
 <DialogHeader>
 <DialogTitle>Administrar gastos fijos</DialogTitle>
 <DialogDescription>
 Se descuentan del &ldquo;Te queda para gastar&rdquo; y definen cuánto debes vender al día para no perder.
 </DialogDescription>
 </DialogHeader>

 <div className="space-y-3">
 <div className="grid grid-cols-2 gap-2">
 <div className="space-y-1">
 <Label className="text-xs">Nombre</Label>
 <Input placeholder="Renta, luz, sueldo…" value={fxName} onChange={(e) => setFxName(e.target.value)} />
 </div>
 <div className="space-y-1">
 <Label className="text-xs">Monto mensual</Label>
 <Input type="number" step="0.01" min="0" placeholder="0.00" value={fxAmount} onChange={(e) => setFxAmount(e.target.value)} />
 </div>
 </div>
 <div className="flex items-center gap-4">
 {!fxWeekly && (
 <div className="space-y-1 flex-1">
 <Label className="text-xs">Día de pago del mes</Label>
 <Select value={fxDay} onValueChange={setFxDay}>
 <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
 <SelectContent className="max-h-56">
 {Array.from({ length: 31 }, (_, i) => String(i + 1)).map((d) => (
 <SelectItem key={d} value={d}>{d}</SelectItem>
 ))}
 </SelectContent>
 </Select>
 </div>
 )}
 <label className="flex items-center gap-2 text-sm text-fg-muted pt-4 cursor-pointer">
 <input type="checkbox" checked={fxWeekly} onChange={(e) => setFxWeekly(e.target.checked)} className="accent-brand-strong" />
 Es semanal
 </label>
 </div>
 <Button onClick={saveFixed} disabled={fxSaving} className="w-full bg-primary hover:bg-primary/90 text-primary-foreground">
 {fxSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Agregar
 </Button>

 <div className="border-t border-line pt-2 max-h-56 overflow-y-auto space-y-1">
 {fixedItems.length === 0 && <p className="text-xs text-fg-subtle py-2 text-center">Sin gastos fijos registrados</p>}
 {fixedItems.map((fx) => (
 <div key={fx.id} className="flex items-center justify-between gap-2 rounded-md border border-line px-3 py-1.5">
 <div className="min-w-0 flex-1">
 <p className={`text-sm truncate ${fx.active ? 'text-fg font-medium' : 'text-fg-subtle line-through'}`}>{fx.name}</p>
 <p className="text-caption text-fg-subtle">
 {formatCurrency(fx.amount)} · {fx.frequency === 'MONTHLY' ? `día ${fx.paymentDay}` : 'semanal'}
 </p>
 </div>
 <Button variant="ghost" size="sm" className="h-7 text-xs text-fg-muted" onClick={() => toggleFixed(fx)}>
 {fx.active ? 'Desactivar' : 'Activar'}
 </Button>
 <Button variant="ghost" size="sm" className="h-7 text-xs text-danger-700" onClick={() => deleteFixed(fx)}>
 Eliminar
 </Button>
 </div>
 ))}
 </div>
 </div>

 <DialogFooter>
 <DialogClose asChild>
 <Button variant="outline" className="border-line-strong">Cerrar</Button>
 </DialogClose>
 </DialogFooter>
 </DialogContent>
 </Dialog>

 {/* Cash Entry Dialog */}
      <Dialog open={cashDialogOpen} onOpenChange={(o) => {
        setCashDialogOpen(o);
        if (!o) { setCashAmount(''); setCashDesc(''); setCashCategory(''); setCashRecordedAt(''); setCashRecordedTime(''); }
      }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-fg">
              {cashType === 'INCOME' ? ' Registrar Ingreso' :
               cashType === 'EXPENSE' ? ' Registrar Egreso' : ' Registrar Transferencia'}
            </DialogTitle>
            <DialogDescription>
              {cashType === 'EXPENSE'
                ? 'Selecciona de dónde retirar el dinero'
                : 'Registra un movimiento en la caja fuerte'}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCashSubmit}>
            <div className="space-y-4 py-4">
              {/* Type selector */}
              <div className="flex gap-2">
                <Button type="button" variant={cashType === 'INCOME' ? 'default' : 'outline'}
                  onClick={() => { setCashType('INCOME'); setCashCategory('manual_deposit'); }}
                  className={cashType === 'INCOME' ? 'bg-primary flex-1' : 'border-line-strong text-fg-muted flex-1'}>
                  <ArrowUpFromLine className="mr-2 h-4 w-4" /> Ingreso
                </Button>
                <Button type="button" variant={cashType === 'EXPENSE' ? 'default' : 'outline'}
                  onClick={() => { setCashType('EXPENSE'); setCashCategory('profit_withdrawal'); }}
                  className={cashType === 'EXPENSE' ? 'bg-danger-600 flex-1' : 'border-line-strong text-fg-muted flex-1'}>
                  <ArrowDownToLine className="mr-2 h-4 w-4" /> Egreso
                </Button>
              </div>

              {/* Category (for expenses) */}
              {(cashType === 'EXPENSE' || cashType === 'INCOME') && (
                <div className="space-y-2">
                  <Label>Categoría / Fuente</Label>
                  <Select value={cashCategory} onValueChange={setCashCategory}>
                    <SelectTrigger className="border-line bg-canvas text-fg">
                      <SelectValue placeholder="Selecciona categoría" />
                    </SelectTrigger>
                    <SelectContent>
                      {(CATEGORY_OPTIONS[cashType as keyof typeof CATEGORY_OPTIONS] || []).map(opt => (
                        <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {cashType === 'EXPENSE' && cashCategory === 'profit_withdrawal' && (
                    <p className="text-xs text-brand">
                       Retirarás SOLO de las ganancias acumuladas (precio - costo).
                      Disponible: {summary ? formatCurrency(summary.sales.availableProfit) : '—'}
                    </p>
                  )}
                  {cashType === 'EXPENSE' && cashCategory === 'profit_cost_withdrawal' && (
                    <p className="text-xs text-warn-700">
                       Retirarás de ganancias + costos (el total de ventas).
                      Disponible: {summary ? formatCurrency(summary.sales.combinedAvailable) : '—'}
                    </p>
                  )}
                </div>
              )}

              {/* Amount */}
              <div className="space-y-2">
                <Label htmlFor="cash-amount">Monto</Label>
                <Input id="cash-amount" type="number" step="0.01" min="0.01"
                  value={cashAmount} onChange={e => setCashAmount(e.target.value)}
                  placeholder="0.00" required
                  className="border-line bg-canvas text-fg text-lg font-semibold" />
              </div>

              {/* Description */}
              <div className="space-y-2">
                <Label htmlFor="cash-desc">Descripción</Label>
                <Input id="cash-desc" value={cashDesc} onChange={e => setCashDesc(e.target.value)}
                  placeholder={cashType === 'INCOME' ? 'Ej: Depósito semanal' : 'Ej: Retiro para proveedor'}
                  className="border-line bg-canvas text-fg" />
              </div>

              {/* Payment Method */}
              <div className="space-y-2">
                <Label className="flex items-center gap-1">
                  Método de pago
                  {cashType === 'EXPENSE' && <span className="text-danger-700">*</span>}
                </Label>
                <Select
                  value={cashPaymentMethod}
                  onValueChange={(v) => {
                    setCashPaymentMethod(v);
                    // Si se retira de un metodo que NO afecta caja, la categoria
                    // solo puede ser un retiro mixto (ganancias + costos) del apartado.
                    if (cashType === 'EXPENSE' && v !== '__none__' && v) {
                      const pm = paymentMethods.find(p => String(p.id) === v);
                      if (pm && pm.affectsCash === false && cashCategory === 'profit_withdrawal') {
                        setCashCategory('profit_cost_withdrawal');
                      }
                    }
                  }}
                >
                  <SelectTrigger className="border-line bg-canvas text-fg">
                    <SelectValue placeholder={cashType === 'EXPENSE' ? 'Selecciona de dónde sale el dinero' : 'Seleccionar (opcional)'} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Caja general (sin método)</SelectItem>
                    {paymentMethods.map(pm => (
                      <SelectItem key={pm.id} value={String(pm.id)}>
                        {pm.name}{pm.affectsCash === false ? ' (no afecta caja)' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {cashType === 'EXPENSE' && !cashPaymentMethod && (
                  <p className="text-xs text-warn-700">Selecciona de qué método de pago sale el egreso.</p>
                )}
              </div>

              {/* Date/Time */}
              <div className="space-y-2">
                <Label className="flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" /> Fecha y hora (opcional)
                </Label>
                <div className="flex gap-2">
                  <Input type="date" value={cashRecordedAt} onChange={e => setCashRecordedAt(e.target.value)}
                    className="flex-1 border-line bg-canvas text-fg" />
                  <Input type="time" value={cashRecordedTime} onChange={e => setCashRecordedTime(e.target.value)}
                    className="w-28 border-line bg-canvas text-fg" />
                </div>
                <p className="text-xs text-fg-subtle">Si no seleccionas, se usará la fecha/hora actual</p>
              </div>
            </div>

            <DialogFooter>
              <DialogClose asChild>
                <Button variant="secondary" type="button" disabled={cashLoading}>Cancelar</Button>
              </DialogClose>
              <Button type="submit" disabled={cashLoading || !cashAmount || !cashCategory}>
                {cashLoading ? (
                  <span className="flex items-center gap-2">
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                    Registrando...
                  </span>
                ) : (
                  cashType === 'INCOME' ? ' Registrar ingreso' :
                  cashType === 'EXPENSE' ? ' Registrar egreso' : ' Registrar'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Import CSV Dialog */}
      <Dialog open={importOpen} onOpenChange={o => { setImportOpen(o); if (!o) setImportCsv(''); }}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Importar CSV</DialogTitle>
            <DialogDescription>
              Columnas: tipo, categoria, monto, descripcion, metodo_pago, usuario, fecha.
              El CSV puede traer o no la fila de encabezado (tipo, categoria, monto...).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input
              type="file"
              accept=".csv,text/csv"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setImportCsv(await file.text());
                e.target.value = '';
              }}
              className="border-line bg-canvas text-fg"
            />
            <Label className="text-xs text-fg-subtle">O pega el contenido del CSV:</Label>
            <textarea
              value={importCsv}
              onChange={e => setImportCsv(e.target.value)}
              placeholder={'tipo,categoria,monto,descripcion,metodo_pago,usuario,fecha\nEXPENSE,purchase,150,Compra mercancía,Caja,,\nINCOME,manual_deposit,50,Depósito,,\n'}
              rows={8}
              className="w-full rounded-md bg-surface p-3 text-xs text-fg font-mono outline-none focus:border-fg-muted"
            />
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="secondary" disabled={importLoading}>Cancelar</Button>
            </DialogClose>
            <Button onClick={handleImportCsv} disabled={importLoading || !importCsv.trim()}>
              {importLoading ? 'Importando...' : 'Importar CSV'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reset Finance Dialog */}
      <Dialog open={resetOpen} onOpenChange={o => { setResetOpen(o); if (!o) setResetPassword(''); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reiniciar Finanzas</DialogTitle>
            <DialogDescription>
              Se eliminarán TODAS las ventas, reembolsos y registros de caja (ingresos, egresos y transferencias).
              Esta acción requiere la contraseña de un administrador y no se puede deshacer.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="reset-password">Contraseña de administrador</Label>
            <Input
              id="reset-password"
              type="password"
              value={resetPassword}
              onChange={e => setResetPassword(e.target.value)}
              placeholder="••••••••"
              className="border-line bg-canvas text-fg"
            />
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="secondary" disabled={resetLoading}>Cancelar</Button>
            </DialogClose>
            <Button className="bg-danger-600 hover:bg-danger-600/90" onClick={handleResetFinance} disabled={resetLoading || !resetPassword}>
              {resetLoading ? 'Reiniciando...' : 'Reiniciar finanzas'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Finance Verifier Dialog */}
      <FinanceVerifier
        open={verifyOpen}
        onOpenChange={setVerifyOpen}
        summary={summary}
        userName={session?.user?.name || ''}
        onVerified={(info) => setLastVerified(info)}
      />
    </div>
  );
}
