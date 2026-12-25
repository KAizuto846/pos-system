'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { AlertTriangle, Bell, CheckCircle2, Clock, PackageX, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

interface StockAlert {
 id: number;
 saleId: number;
 productName: string;
 quantitySold: number;
 stockBefore: number;
 stockAfter: number;
 shortage: number;
}
interface DeliveryNotice {
 id: number;
 orderId: number | null;
 supplierName: string;
 customerName: string;
 items: Array<{ name: string; quantity: number }>;
}
const SNOOZE_KEY = 'pos.notices.snoozed';

export default function NoticeCenter() {
 const [alerts, setAlerts] = useState<StockAlert[]>([]);
 const [notices, setNotices] = useState<DeliveryNotice[]>([]);
 const [open, setOpen] = useState(false);
 const [busy, setBusy] = useState<string | null>(null);
 const [snoozed, setSnoozed] = useState<Record<string, number>>({});

 useEffect(() => {
 try {
 const raw = window.localStorage.getItem(SNOOZE_KEY);
 if (raw) setSnoozed(JSON.parse(raw));
 } catch { /* sin almacenamiento */ }
 }, []);

 const load = useCallback(async () => {
 try {
 const [ar, nr] = await Promise.all([
 fetch('/api/stock-alerts').then((r) => (r.ok ? r.json() : { alerts: [] })) as Promise<{ alerts?: StockAlert[] }>,
 fetch('/api/delivery-notices').then((r) => (r.ok ? r.json() : { notices: [] })) as Promise<{ notices?: DeliveryNotice[] }>,
 ]);
 setAlerts(ar.alerts || []);
 setNotices(nr.notices || []);
 } catch { /* silencioso, se reintenta */ }
 }, []);

 useEffect(() => {
 const t = setTimeout(() => { void load(); }, 0);
 const i = setInterval(() => { void load(); }, 30000);
 return () => { clearTimeout(t); clearInterval(i); };
 }, [load]);

 const now = Date.now();
 const visibleAlerts = useMemo(() => alerts.filter((a) => !(snoozed[`a:${a.id}`] > now)), [alerts, snoozed, now]);
 const visibleNotices = useMemo(() => notices.filter((n) => !(snoozed[`n:${n.id}`] > now)), [notices, snoozed, now]);
 const count = visibleAlerts.length + visibleNotices.length;

 const saveSnooze = (key: string, ms: number) => {
 const next = { ...snoozed, [key]: Date.now() + ms };
 setSnoozed(next);
 try { window.localStorage.setItem(SNOOZE_KEY, JSON.stringify(next)); } catch { /* sin almacenamiento */ }
 };

 const ack = async (id: number) => {
 setBusy(`a:${id}`);
 try {
 const res = await fetch(`/api/stock-alerts/${id}/ack`, { method: 'POST' });
 if (!res.ok) { toast.error('No se pudo reconocer el aviso'); return; }
 setAlerts((prev) => prev.filter((a) => a.id !== id));
 } catch { toast.error('Error de conexión'); }
 finally { setBusy(null); }
 };

 const confirmNotice = async (id: number) => {
 setBusy(`n:${id}`);
 try {
 const res = await fetch(`/api/delivery-notices/${id}/confirm`, { method: 'POST' });
 if (!res.ok) { toast.error('No se pudo confirmar el aviso'); return; }
 toast.success('Llegada confirmada');
 setNotices((prev) => prev.filter((n) => n.id !== id));
 } catch { toast.error('Error de conexión'); }
 finally { setBusy(null); }
 };

 return (
 <>
 <button
 type="button"
 onClick={() => setOpen(true)}
 className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-line text-fg-muted transition-colors hover:bg-surface-3 hover:text-fg"
 aria-label={count > 0 ? `Avisos (${count})` : 'Avisos'}
 title="Avisos"
 >
 <Bell className="h-4 w-4" />
 {count > 0 && (
 <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-danger-700 px-1 text-caption font-semibold text-canvas">
 {count}
 </span>
 )}
 </button>

 {open && (
 <div className="fixed inset-0 z-[130] flex justify-end bg-black/50" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
 <aside role="dialog" aria-modal="true" aria-label="Avisos" className="flex h-full w-full max-w-md flex-col border-l border-line bg-surface shadow-float">
 <div className="flex items-center justify-between border-b border-line px-5 py-4">
 <div>
 <h2 className="text-body font-semibold text-fg">Avisos</h2>
 <p className="text-small text-fg-muted">{count === 0 ? 'Todo al día' : `${count} pendiente(s)`}</p>
 </div>
 <button type="button" onClick={() => setOpen(false)} className="rounded-md p-1.5 text-fg-muted hover:bg-surface-3 hover:text-fg" aria-label="Cerrar avisos">
 <X className="h-4 w-4" />
 </button>
 </div>
 <div className="flex-1 space-y-5 overflow-y-auto p-5">
 {count === 0 && <p className="text-body text-fg-muted">No hay avisos por atender.</p>}
 {visibleAlerts.length > 0 && (
 <section className="space-y-2">
 <p className="text-caption font-semibold text-fg-subtle">Stock bajo / ventas sin existencia</p>
 {visibleAlerts.map((a) => (
 <div key={a.id} className="rounded-lg border border-line bg-surface-2 p-3">
 <div className="flex items-start gap-2">
 <PackageX className="mt-0.5 h-4 w-4 shrink-0 text-danger-700" />
 <div className="min-w-0 flex-1">
 <p className="text-small font-medium text-fg">{a.productName}</p>
 <p className="text-caption text-fg-muted">Venta #{a.saleId} · {a.quantitySold} cobrada(s) · stock {a.stockBefore} → {a.stockAfter}</p>
 </div>
 <Badge variant="outline" className="text-caption">pendiente</Badge>
 </div>
 <div className="mt-2 flex flex-wrap gap-1.5">
 <Link href={`/products?q=${encodeURIComponent(a.productName)}`} onClick={() => setOpen(false)} className="rounded-md border border-line px-2 py-1 text-caption text-fg-muted hover:bg-surface-3 hover:text-fg">Atender</Link>
 <button type="button" onClick={() => saveSnooze(`a:${a.id}`, 3600000)} className="flex items-center gap-1 rounded-md border border-line px-2 py-1 text-caption text-fg-muted hover:bg-surface-3 hover:text-fg"><Clock className="h-3 w-3" /> Posponer 1 h</button>
 <Button size="sm" className="h-7 text-caption" disabled={busy === `a:${a.id}`} onClick={() => ack(a.id)}>
 <CheckCircle2 className="mr-1 h-3 w-3" /> Reconoce
 </Button>
 </div>
 </div>
 ))}
 </section>
 )}
 {visibleNotices.length > 0 && (
 <section className="space-y-2">
 <p className="text-caption font-semibold text-fg-subtle">Llegadas de pedidos</p>
 {visibleNotices.map((n) => (
 <div key={n.id} className="rounded-lg border border-line bg-surface-2 p-3">
 <div className="flex items-start gap-2">
 <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn-700" />
 <div className="min-w-0 flex-1">
 <p className="text-small font-medium text-fg">Pedido de {n.customerName}</p>
 <p className="text-caption text-fg-muted">{n.orderId ? `Pedido #${n.orderId}` : 'Llegada directa'} · {n.supplierName} · {n.items.map((i) => `${i.name}${i.quantity ? ` ×${i.quantity}` : ''}`).join(', ')}</p>
 </div>
 </div>
 <div className="mt-2 flex flex-wrap gap-1.5">
 <Link href="/orders" onClick={() => setOpen(false)} className="rounded-md border border-line px-2 py-1 text-caption text-fg-muted hover:bg-surface-3 hover:text-fg">Atender</Link>
 <button type="button" onClick={() => saveSnooze(`n:${n.id}`, 3600000)} className="flex items-center gap-1 rounded-md border border-line px-2 py-1 text-caption text-fg-muted hover:bg-surface-3 hover:text-fg"><Clock className="h-3 w-3" /> Posponer 1 h</button>
 <Button size="sm" className="h-7 text-caption" disabled={busy === `n:${n.id}`} onClick={() => confirmNotice(n.id)}>
 <CheckCircle2 className="mr-1 h-3 w-3" /> Confirmar llegada
 </Button>
 </div>
 </div>
 ))}
 </section>
 )}
 </div>
 </aside>
 </div>
 )}
 </>
 );
}
