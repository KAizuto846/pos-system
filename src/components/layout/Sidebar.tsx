'use client';

import { useState, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useRouter, usePathname } from 'next/navigation';
import {
 LayoutDashboard,
 Percent,
 Settings2,
 ShoppingCart,
 Package,
 Users,
 Truck,
 Wallet,
 Receipt,
 DollarSign,
 ClipboardList,
 BarChart3,
 Upload,
 LogOut,
 X,
 ClipboardCheck,
 UserRound,
 Settings,
 RefreshCw,
 CheckCircle2,
 Loader2,
  ShieldCheck,
  CalendarDays, TrendingUp, Workflow, MessageCircle, Megaphone, Search, XCircle } from 'lucide-react';
import { signOut, useSession } from 'next-auth/react';
import toast from 'react-hot-toast';
import { cn, formatCurrency } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import VersionBadge from '@/components/VersionBadge';
import { useBusiness } from '@/hooks/useBusiness';
import { useWindowAccess } from '@/hooks/useWindowAccess';
import { useSidebarPrefs } from '@/hooks/useSidebarPrefs';
import { cashierVisibleHrefs } from '@/lib/window-access';
import { NAV_PAGES } from '@/lib/shortcuts';
import { usePosStore, removeStoredCart } from '@/store/pos-store';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogTrigger,
  DialogClose,
} from '@/components/ui/dialog';

interface SidebarProps {
  open: boolean;
  onClose: () => void;
}

interface ShiftResult {
  id: number;
  startDate: string;
  endDate: string;
  totalSales: number;
  totalAmount: number;
  totalCost: number;
  totalRefunds: number;
  refundAmount: number;
  netAmount: number;
  totalTax?: number;
 openingAmount?: number;
  byPaymentMethod: string;
}

interface PmBreakdown {
  count: number;
  total: number;
  cashReceived: number;
  change: number;
}

function parsePm(json: string): Record<string, PmBreakdown> {
  try {
    return JSON.parse(json);
  } catch {
    return {};
  }
}

function formatShiftDate(dateStr: string) {
  return new Date(dateStr).toLocaleString('es-MX', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const navLinks = [
 { href: '/', label: 'Dashboard', icon: LayoutDashboard },
 { href: '/pos', label: 'POS (Punto de Venta)', icon: ShoppingCart },
 { href: '/products', label: 'Productos', icon: Package },
 { href: '/customers', label: 'Clientes', icon: UserRound },
 { href: '/calendar', label: 'Calendario', icon: CalendarDays },
 { href: '/suppliers', label: 'Proveedores y dptos.', icon: Truck },
 { href: '/payment-methods', label: 'Métodos de Pago', icon: Wallet },
 { href: '/sales', label: 'Ventas', icon: Receipt },
];

const adminLinks = [
 { href: '/users', label: 'Usuarios', icon: Users },
 { href: '/taxes', label: 'Impuestos', icon: Percent },
 { href: '/audit', label: 'Registro de Auditoría', icon: ShieldCheck },
 { href: '/admin', label: 'Administración', icon: Settings2 },
 { href: '/admin/whatsapp', label: 'WhatsApp', icon: MessageCircle },
 { href: '/rentabilidad', label: 'Rentabilidad', icon: TrendingUp },
 { href: '/automatizaciones', label: 'Automatizaciones', icon: Workflow },
 { href: '/mensajes', label: 'Mensajes y anuncios', icon: Megaphone },
];

const extraLinks = [
 { href: '/orders', label: 'Pedidos', icon: ClipboardList },
 { href: '/reports', label: 'Reportes', icon: BarChart3 },
];

interface LinkDef {
 href: string;
 label: string;
 icon: React.ComponentType<{ className?: string }>;
}

// G5: enlaces agrupados por uso para que el ADMIN no vea una columna de 20 filas sin jerarquía.
const navGroups: Array<{ title: string; adminOnly?: boolean; links: LinkDef[] }> = [
 { title: 'Operación', links: [...navLinks, ...extraLinks] },
 { title: 'Administración', adminOnly: true, links: adminLinks },
];

export default function Sidebar({ open, onClose }: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { data: session } = useSession();
  const business = useBusiness();
  const { allowed: cashierWindows } = useWindowAccess();
 const { hidden: hiddenSidebar } = useSidebarPrefs();
 const isAdmin = session?.user?.role === 'ADMIN';
 const visibleForRole = cashierVisibleHrefs(session?.user?.role, cashierWindows);
  // El ayudante (HELPER) tiene los permisos de un cajero excepto inventario
  // y pedidos: no ve esos enlaces ni puede cerrar turno por su cuenta.
  const isHelper = session?.user?.role === 'HELPER';
  const isCashier = session?.user?.role === 'CASHIER' || isAdmin || isHelper;
  const canCloseShift = isCashier;
  const [closingShift, setClosingShift] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [cashDeliveredInput, setCashDeliveredInput] = useState('');
  const [cashLeftInput, setCashLeftInput] = useState('');
  // Resumen del corte por correo (§6): casilla del cierre, encendida por defecto.
  const [sendSummaryEmail, setSendSummaryEmail] = useState(true);
  const [shiftResult, setShiftResult] = useState<ShiftResult | null>(null);
  const [shiftPreview, setShiftPreview] = useState<ShiftResult | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
   const [navQuery, setNavQuery] = useState('');

   // Atajo de navegación («G luego P») por ruta, para el tooltip del enlace.
   const shortcutByHref = useMemo(() => {
   const map = new Map<string, string>();
   for (const page of NAV_PAGES) map.set(page.href, `G luego ${page.letter}`);
   return map;
   }, []);

   const normalizedQuery = navQuery.trim().toLowerCase();
   const filteredGroups = useMemo(
   () =>
   navGroups
   .filter((g) => !g.adminOnly || isAdmin)
   .map((g) => ({
   ...g,
   links: g.links.filter((link) => {
 if (hiddenSidebar.includes(link.href)) return false;
   if (!isAdmin && !visibleForRole.has(link.href)) return false;
   if (normalizedQuery && !link.label.toLowerCase().includes(normalizedQuery)) return false;
   return true;
   }),
   }))
   .filter((g) => g.links.length > 0),
   [isAdmin, visibleForRole, normalizedQuery, hiddenSidebar]
   );

  const buildShiftPayload = () => {
    // Sin fechas: el servidor calcula el rango del turno (inicia donde termino
    // el ultimo corte). Asi las ventas NO se reinician a las 00:00.
    return {};
  };

  const pms = shiftPreview ? parsePm(shiftPreview.byPaymentMethod) : {};
 const cashExpected = shiftPreview
 ? (shiftPreview.openingAmount || 0) + Object.entries(pms).filter(([name]) => /efectivo|cash/i.test(name)).reduce((s, [, v]) => s + (v.cashReceived || 0) - (v.change || 0), 0)
 : 0;
 const cashCounted = (parseFloat(cashDeliveredInput) || 0) + (parseFloat(cashLeftInput) || 0);
 const cashDiff = cashCounted - cashExpected;

 const loadShiftPreview = useCallback(async () => {
    setLoadingPreview(true);
    try {
      const res = await fetch('/api/shift-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...buildShiftPayload(), preview: true }),
      });
      if (!res.ok) throw new Error('Error al cargar resumen');
      setShiftPreview(await res.json());
    } catch {
      setShiftPreview(null);
    } finally {
      setLoadingPreview(false);
    }
  }, []);

  const businessName = business.businessName || 'Helios';
 
  const isActive = (href: string) => {
    if (href === '/') return pathname === '/';
    return pathname.startsWith(href);
  };

  const renderLink = (link: LinkDef) => {
   const Icon = link.icon;
   const active = isActive(link.href);
   const shortcut = shortcutByHref.get(link.href);
   return (
   <Link
   key={link.href}
   href={link.href}
   onClick={onClose}
   aria-current={active ? 'page' : undefined}
   title={shortcut ? `${link.label} · ${shortcut}` : link.label}
   className={cn(
   'flex items-center gap-3 rounded-lg px-3 h-9 text-sm font-medium transition-colors',
   active
   ? 'bg-primary/20 text-primary shadow-[inset_2px_0_0_var(--color-primary)]'
   : 'text-fg-muted hover:bg-surface-3 hover:text-fg'
   )}
   >
   <Icon className="h-5 w-5 flex-shrink-0" />
   <span className="truncate">{link.label}</span>
   </Link>
   );
   };

  return (
    <>
      {/* Mobile overlay */}
      {open && (
        <div
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          onClick={onClose}
        />
      )}

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-64 flex-col bg-surface-2 text-fg-muted transition-transform duration-300 lg:static lg:translate-x-0',
          open ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        {/* Logo & Title */}
        <div className="flex h-16 items-center justify-between border-b border-line px-6">
          <div className="flex items-center gap-3">
            {business.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={business.logo}
                alt="Logo del negocio"
                className="h-9 w-9 shrink-0 rounded-lg border border-line bg-[#f7f4ee] object-contain" style={{ aspectRatio: '1 / 1' }}
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-[#1f1b16]" style={{ aspectRatio: '1 / 1' }}>
 <img src="/icons/helios-mark-light.svg" alt="" className="h-8 w-8 [image-rendering:pixelated]" style={{ aspectRatio: '1 / 1' }} />
 </div>
            )}
            <span className="text-lg font-semibold text-fg">{businessName}</span>
          </div>
          <button
            onClick={onClose}
            className="rounded-md p-1 text-fg-subtle hover:text-fg lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto py-3 px-3" aria-label="Ventanas del sistema">
         <div className="relative mb-2 px-1">
         <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
         <Input
         value={navQuery}
         onChange={(e) => setNavQuery(e.target.value)}
         placeholder="Buscar ventana…"
         aria-label="Buscar ventana en el menú"
         className="h-8 border-line bg-canvas pl-8 text-small"
         />
         </div>
         {filteredGroups.length === 0 && (
         <p className="flex items-center gap-2 px-3 py-3 text-small text-fg-subtle">
         <XCircle className="h-4 w-4 shrink-0" aria-hidden /> Sin ventanas que coincidan
         </p>
         )}
         {filteredGroups.map((group, idx) => (
         <div key={group.title} className={cn(idx > 0 && 'mt-3 border-t border-line pt-2')}>
         <p className="px-3 pb-1 text-caption font-semibold text-fg-subtle">{group.title}</p>
         <div className="space-y-0.5">{group.links.map(renderLink)}</div>
         </div>
         ))}
         </nav>

        {/* Bottom Actions */}
        <div className="border-t border-line p-3 space-y-2">
        {/* Mi cuenta: foto de perfil + nombre; abre /account */}
        <Link
        href="/account"
        onClick={onClose}
        className={cn(
        'flex items-center gap-3 rounded-lg px-3 h-9 text-sm font-medium transition-colors',
        isActive('/account')
        ? 'bg-primary/20 text-primary'
        : 'text-fg-muted hover:bg-surface-3 hover:text-fg'
        )}
        title="Mi cuenta"
        >
        {session?.user?.avatar ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
        src={session.user.avatar}
        alt="Mi foto de perfil"
        className="h-8 w-8 flex-shrink-0 rounded-full object-cover ring-1 ring-line"
        />
        ) : (
        <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-primary/15 text-sm font-semibold text-primary">
        {(session?.user?.name || 'U').trim().charAt(0).toUpperCase()}
        </span>
        )}
        <span className="min-w-0 truncate">{session?.user?.name || 'Mi cuenta'}</span>
        <UserRound className="ml-auto h-4 w-4 flex-shrink-0 text-fg-subtle" />
        </Link>
        <Link
        href="/settings"
        onClick={onClose}
            className={cn(
              'flex items-center gap-3 rounded-lg px-3 h-9 text-sm font-medium transition-colors',
              isActive('/settings')
                ? 'bg-primary/20 text-primary'
                : 'text-fg-muted hover:bg-surface-3 hover:text-fg'
            )}
          >
            <Settings className="h-5 w-5" />
            <span>Configuración</span>
          </Link>
          {canCloseShift && (
            <Dialog
              open={dialogOpen}
              onOpenChange={(o) => {
              setDialogOpen(o);
              if (o) {
              setShiftResult(null);
              setShiftPreview(null);
              loadShiftPreview();
              } else {
              setShiftResult(null);
              setShiftPreview(null);
              setCashDeliveredInput('');
              setCashLeftInput('');
              }
              }}
            >
              <DialogTrigger asChild>
                <Button
                  variant="ghost"
                  className="w-full justify-start gap-3 text-fg-muted hover:bg-surface-3 hover:text-primary"
                >
                  <ClipboardCheck className="h-5 w-5" />
                  <span>Cerrar Turno</span>
                </Button>
              </DialogTrigger>
              <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-lg">
                <DialogHeader className="shrink-0">
                  <DialogTitle className="flex items-center gap-2">
                    {shiftResult ? (
                      <>
                        <CheckCircle2 className="h-5 w-5 text-ok-400" />
                        Turno cerrado
                      </>
                    ) : (
                      <>
                        <ClipboardCheck className="h-5 w-5" />
                        Cerrar Turno
                      </>
                    )}
                  </DialogTitle>
                  <DialogDescription>
                    {shiftResult
                      ? 'Resumen de las ventas de tu turno.'
                      : shiftPreview
                        ? 'Revisa los datos de tu turno antes de confirmar el corte.'
                        : 'Se generará un reporte con las ventas de tu turno hasta ahora.'}
                  </DialogDescription>
                </DialogHeader>

                {shiftResult || shiftPreview ? (
                  <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
                    <div className="flex items-center justify-between rounded-lg border border-line bg-surface-3/60 px-4 py-2.5">
                      <span className="text-sm text-fg-subtle">Turno</span>
                      <span className="text-sm font-medium text-fg">
                        {formatShiftDate((shiftResult ?? shiftPreview)!.startDate)} — {formatShiftDate((shiftResult ?? shiftPreview)!.endDate)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded-lg border border-line bg-surface-3/60 px-4 py-2.5">
                      <span className="text-sm text-fg-subtle">Ventas totales</span>
                      <span className="text-lg font-semibold text-fg">{(shiftResult ?? shiftPreview)!.totalSales}</span>
                    </div>
                    <div className="flex items-center justify-between rounded-lg border border-line bg-surface-3/60 px-4 py-2.5">
                    <span className="text-sm text-fg-subtle">Monto total</span>
                    <span className="text-lg font-semibold text-ok-400">{formatCurrency((shiftResult ?? shiftPreview)!.totalAmount)}</span>
                    </div>
                    <div className="flex items-center justify-between rounded-lg border border-line bg-surface-3/60 px-4 py-2.5">
                    <span className="text-sm text-fg-subtle">Impuestos netos</span>
                    <span className="text-lg font-semibold text-fg">{formatCurrency((shiftResult ?? shiftPreview)!.totalTax || 0)}</span>
                    </div>

                    <div>
                      <p className="mb-1.5 text-xs font-semibold text-fg-subtle">
                        Por método de pago
                      </p>
                      <div className="space-y-1.5">
                        {Object.entries(parsePm((shiftResult ?? shiftPreview)!.byPaymentMethod)).map(([name, pm]) => (
                          <div
                            key={name}
                            className="rounded-lg border border-line bg-surface-3/60 px-4 py-2"
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-sm font-medium text-fg">{name}</span>
                              <Badge variant="outline" className="text-xs">
                                {pm.count} {pm.count === 1 ? 'venta' : 'ventas'}
                              </Badge>
                            </div>
                            <div className="mt-1 flex items-center justify-between text-sm">
                              <span className="text-fg-subtle">Total</span>
                              <span className="font-semibold text-fg">{formatCurrency(pm.total)}</span>
                            </div>
                            {pm.cashReceived > 0 && (
                              <div className="flex items-center justify-between text-xs text-fg-subtle">
                                <span>Efectivo recibido</span>
                                <span>{formatCurrency(pm.cashReceived)}</span>
                              </div>
                            )}
                            {pm.change > 0 && (
                              <div className="flex items-center justify-between text-xs text-fg-subtle">
                                <span>Cambio entregado</span>
                                <span>{formatCurrency(pm.change)}</span>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>

                    {(shiftResult ?? shiftPreview)!.totalRefunds > 0 && (
                      <div className="flex items-center justify-between rounded-lg border border-danger-200 bg-danger-50 px-4 py-2.5">
                        <span className="text-sm text-fg-subtle">
                          Reembolsos ({(shiftResult ?? shiftPreview)!.totalRefunds})
                        </span>
                        <span className="text-sm font-semibold text-danger-400">
                          -{formatCurrency((shiftResult ?? shiftPreview)!.refundAmount)}
                        </span>
                      </div>
                    )}

                    <Separator className="my-1" />

                    <div className="flex items-center justify-between rounded-lg bg-surface-3 px-4 py-3">
                    <span className="text-sm font-semibold text-fg">Neto del turno</span>
                    <span className="text-xl font-semibold text-ok-400">
                    {formatCurrency((shiftResult ?? shiftPreview)!.netAmount)}
                    </span>
                    </div>

                    {!shiftResult && (
                    <>
                    <Separator className="my-1" />
                    <p className="text-xs font-semibold text-fg-subtle">
                    Arqueo de caja (efectivo)
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                    <Label htmlFor="cash-delivered" className="text-xs">Entregas</Label>
                    <Input
                    id="cash-delivered"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={cashDeliveredInput}
                    onChange={(e) => setCashDeliveredInput(e.target.value)}
                    />
                    </div>
                    <div className="space-y-1">
                    <Label htmlFor="cash-left" className="text-xs">Dejas en caja</Label>
                    <Input
                    id="cash-left"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={cashLeftInput}
                    onChange={(e) => setCashLeftInput(e.target.value)}
                    />
                    </div>
                    </div>
                    <p className="text-caption text-fg-subtle">
                    El dinero que entregas + el que dejas en caja se comparan con lo que debería haber según tus ventas en efectivo.
                    </p>
 {shiftPreview && (
 <div className="space-y-1 rounded-lg border border-dashed border-line bg-surface px-3 py-2 text-small">
 <div className="flex justify-between">
 <span className="text-fg-muted">Esperado en caja</span>
 <span className="font-mono tabular-nums text-fg">{formatCurrency(cashExpected)}</span>
 </div>
 {(cashDeliveredInput || cashLeftInput) && (
 <>
 <div className="flex justify-between">
 <span className="text-fg-muted">Contado</span>
 <span className="font-mono tabular-nums text-fg">{formatCurrency(cashCounted)}</span>
 </div>
 <div className="flex justify-between border-t border-dashed border-line pt-1">
 <span className="font-medium text-fg">Diferencia</span>
 <span className={cn('font-mono font-semibold tabular-nums', Math.abs(cashDiff) < 0.005 ? 'text-brand-strong' : 'text-danger-600 dark:text-danger-300')}>
 {formatCurrency(cashDiff)}
 </span>
 </div>
 </>
 )}
 </div>
 )}
                    <label className="flex items-center gap-2 text-small text-fg-muted">
                    <input
                    type="checkbox"
                    className="h-4 w-4"
                    checked={sendSummaryEmail}
                    onChange={(e) => setSendSummaryEmail(e.target.checked)}
                    />
                    Enviar el resumen del corte por correo (si falta configurar SMTP, solo se avisa)
                    </label>
                    </>
                    )}
                    </div>
                ) : loadingPreview ? (
                  <div className="flex items-center gap-3 rounded-lg border border-line bg-surface-3/60 px-4 py-3 text-sm text-fg-muted">
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-fg-subtle" />
                    Cargando resumen del turno...
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex items-center gap-3 rounded-lg border border-line bg-surface-3/60 px-4 py-3 text-sm text-fg-muted">
                      <Loader2 className="h-4 w-4 shrink-0 text-ink-500" />
                      El reporte incluye el total de ventas y el desglose por método de pago de tu turno.
                    </div>
                  </div>
                )}

                <DialogFooter className="shrink-0 gap-2 sm:gap-0">
                  {shiftResult ? (
                    <>
                      <DialogClose asChild>
                        <Button variant="outline">Cerrar</Button>
                      </DialogClose>
                      {isAdmin && (
                        <Button onClick={() => router.push('/reports')} className="bg-ok-600 hover:bg-ok-500">
                          Ver reportes
                        </Button>
                      )}
                    </>
                  ) : (
                  <>
                  <DialogClose asChild>
                  <Button variant="outline">Cancelar</Button>
                  </DialogClose>
                  <Button
                  onClick={async () => {
                  // Validar arqueo: entrega y deja en caja son obligatorios
                  const d = parseFloat(cashDeliveredInput);
                  const l = parseFloat(cashLeftInput);
                  if (!Number.isFinite(d) || d < 0 || !Number.isFinite(l) || l < 0) {
                  toast.error('Escribe cuánto entregas y cuánto dejas en caja (números ≥ 0)');
                  return;
                  }
                  setClosingShift(true);
                  try {
                  const res = await fetch('/api/shift-reports', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ ...buildShiftPayload(), cashDelivered: d, cashLeft: l, sendEmail: sendSummaryEmail }),
                  });

                  if (!res.ok) {
                  const err = await res.json();
                  toast.error('No se pudo cerrar el turno: ' + (err.error || 'Error desconocido'));
                  return;
                  }

                  const report: ShiftResult & { emailResult?: { ok: boolean; error?: string } } = await res.json();
                  setShiftResult(report);
                  if (sendSummaryEmail) {
                  if (report.emailResult?.ok) toast.success('Resumen del corte enviado por correo');
                  else if (report.emailResult) toast.error(report.emailResult.error || 'No se pudo enviar el resumen por correo');
                  }
                  } catch (error) {
                  toast.error('Error de conexión al cerrar turno. Inténtalo de nuevo.');
                  console.error('Error closing shift:', error);
                  } finally {
                  setClosingShift(false);
                  }
                  }}
                  disabled={closingShift}
                  >
                        {closingShift ? (
                          <>
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            Generando...
                          </>
                        ) : (
                          'Confirmar corte'
                        )}
                      </Button>
                    </>
                  )}
                </DialogFooter>
              </DialogContent>
            </Dialog>
          )}
          <Button
            variant="ghost"
            className="w-full justify-start gap-3 text-fg-muted hover:bg-surface-3 hover:text-danger-400"
            onClick={async () => {
                  // v5: no dependemos del redirect del servidor (puede resolver
                  // a una URL absoluta errónea detrás de proxies/host distinto).
                  try {
                   usePosStore.getState().clearCart();
                   removeStoredCart();
                   } catch { /* sin almacenamiento local */ }
                   await signOut({ redirect: false });
                   window.location.href = '/login';
                }}
          >
            <LogOut className="h-5 w-5" />
            <span>Logout</span>
          </Button>
          <div className="flex justify-center pt-1">
            <VersionBadge />
          </div>
        </div>
      </aside>
    </>
  );
}
