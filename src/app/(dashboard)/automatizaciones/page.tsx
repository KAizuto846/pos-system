'use client';
import { useConfirm } from '@/components/ui/confirm-dialog';

// Automatizaciones de pedidos (DISENO-MEJORAS-13 §4.5) — ADMIN.
// Lista de tarjetas con probar/ejecutar/historial y alta con filtros,
// horario (día/hora) y acción. El cálculo de cantidades y la continuidad de
// días (no se pierde nada entre pedidos) viven en el servidor.

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Plus, Play, Eye, Trash2, Clock, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

interface SupplierOpt { id: number; name: string; frequencyType: string }
interface Run { id: number; runKey: string; triggeredAt: string; status: string; orderId: number | null; error: string; triggerRef?: string }
interface Auto {
  id: number;
  name: string;
  active: boolean;
  trigger: string;
  schedule: string;
  config: string;
  lastRunAt: string | null;
  suppliers: Array<{ id: number; name: string }>;
  runs: Run[];
}
interface PlanLine { productId: number; name: string; quantity: number; orderQuantity?: number; isBox?: boolean; unitsPerBox?: number | null; explanation: string }
interface Continuity { dateFrom: string; windowDays: number; extended: boolean; daysSinceLast: number; note: string }
interface Plan { supplierId: number; supplierName: string; lines: PlanLine[]; continuity?: Continuity | null }

const TRIGGER_LABEL: Record<string, string> = {
  low_stock: 'Stock bajo (diario)',
  visit: 'Visita del proveedor',
  schedule: 'Por calendario',
};
const ACTION_LABEL: Record<string, string> = {
  draft: 'Borrador (pedido pendiente, sin correo)',
  draft_email: 'Borrador + correo de nota de pedido',
  notify_only: 'Solo aviso (no crea pedido)',
};
const DOW = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

const EMPTY_FORM = {
  name: '',
  supplierIds: [] as number[],
  trigger: 'schedule',
  leadDays: '7',
  safetyDays: '7',
  minMarginPct: '',
  excludeNoSales: false,
  action: 'draft',
  windowDays: '30',
  dayOfWeek: '1',
  time: '08:00',
  catchUpOnBoot: true,
};

function scheduleOf(a: Auto): { dayOfWeek?: number; time?: string } {
  try {
    const s = JSON.parse(a.schedule || '{}');
    const c = JSON.parse(a.config || '{}');
    return { dayOfWeek: s.dayOfWeek ?? c.dayOfWeek, time: s.time ?? c.time };
  } catch {
    return {};
  }
}

function scheduleLabel(a: Auto): string {
  const s = scheduleOf(a);
  const time = s.time || '08:00';
  if (a.trigger === 'visit') return 'El día de la visita del proveedor';
  if (s.dayOfWeek == null && a.trigger === 'schedule') return `Diario ${time}`;
  if (s.dayOfWeek != null) return `${DOW[s.dayOfWeek] ?? `Día ${s.dayOfWeek}`} ${time}`;
  return `Diario ${time}`;
}

export default function AutomatizacionesPage() {
 const confirm = useConfirm();
  const [list, setList] = useState<Auto[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierOpt[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [plan, setPlan] = useState<{ autoId: number; plans: Plan[]; warnings: string[] } | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [aRes, sRes] = await Promise.all([fetch('/api/automations', { cache: 'no-store' }), fetch('/api/suppliers', { cache: 'no-store' })]);
      const ad = await aRes.json().catch(() => ({}));
      if (aRes.ok) setList(Array.isArray(ad.automations) ? ad.automations : []);
      if (sRes.ok) {
        const sd = await sRes.json();
        setSuppliers(Array.isArray(sd) ? sd : Array.isArray(sd.suppliers) ? sd.suppliers : []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/automations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name,
          supplierIds: form.supplierIds,
          trigger: form.trigger,
          schedule: {
            time: form.time,
            ...(form.trigger === 'schedule' && form.dayOfWeek !== '' ? { dayOfWeek: Number(form.dayOfWeek) } : {}),
          },
          config: {
            leadDays: Number(form.leadDays),
            safetyDays: Number(form.safetyDays),
            minMarginPct: form.minMarginPct === '' ? undefined : Number(form.minMarginPct),
            excludeNoSales: form.excludeNoSales,
            action: form.action,
            windowDays: Number(form.windowDays),
            catchUpOnBoot: form.catchUpOnBoot,
          },
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'No se pudo crear');
      toast.success('Automatización creada');
      setShowForm(false);
      setForm({ ...EMPTY_FORM });
      void load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error');
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (a: Auto) => {
    await fetch(`/api/automations/${a.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: !a.active }),
    });
    void load();
  };

  const remove = async (a: Auto) => {
    if (!(await confirm({ title: `¿Borrar la automatización «${a.name}»?`, body: 'Se perderá su configuración y su historial de ejecuciones.', confirmLabel: 'Borrar automatización', destructive: true }))) return;
    await fetch(`/api/automations/${a.id}`, { method: 'DELETE' });
    void load();
  };

  const test = async (a: Auto) => {
    setBusy(a.id);
    try {
      const res = await fetch(`/api/automations/${a.id}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dryRun: true }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'No se pudo probar');
      setPlan({ autoId: a.id, plans: d.plans ?? [], warnings: d.warnings ?? [] });
      toast.success(d.totalItems ? `${d.totalItems} líneas propuestas` : 'Nada que pedir');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error');
    } finally {
      setBusy(null);
    }
  };

  const runNow = async (a: Auto) => {
    if (!(await confirm({ title: `¿Ejecutar «${a.name}» ahora?`, body: 'Si ya corrió hoy no se duplica.', confirmLabel: 'Ejecutar ahora' }))) return;
    setBusy(a.id);
    try {
      const res = await fetch(`/api/automations/${a.id}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'No se pudo ejecutar');
      toast.success(d.message || 'Ejecutada');
      void load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error');
    } finally {
      setBusy(null);
    }
  };

  const cfgOf = (a: Auto) => {
    try {
      return JSON.parse(a.config || '{}') as {
        action?: string; leadDays?: number; safetyDays?: number; minMarginPct?: number;
        excludeNoSales?: boolean; windowDays?: number; catchUpOnBoot?: boolean;
      };
    } catch {
      return {};
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-h1 font-semibold text-fg">Automatizaciones de pedidos</h1>
          <p className="text-body text-fg-muted">
            Propone cuánto pedir: venta media diaria × cobertura − stock − en camino. La ventana de ventas
            se extiende sola si pasaron días desde el último pedido: no se pierde ninguna venta. Probar no crea nada.
          </p>
        </div>
        <Button onClick={() => setShowForm((v) => !v)}>
          <Plus className="mr-1 h-4 w-4" /> Nueva automatización
        </Button>
      </div>

      {showForm && (
        <Card>
          <CardHeader>
            <CardTitle className="text-body">Nueva automatización</CardTitle>
            <CardDescription>
              El motor revisa cada 10 minutos. Si el equipo estaba apagado a la hora, la ejecuta al arrancar
              (catch-up) y el pedido incluye las ventas de todos los días transcurridos. La cantidad se redondea
              a cajas si el producto se pide por caja.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1 sm:col-span-2"><Label>Nombre</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ej. Pedido semanal limpieza" /></div>
            <div className="space-y-1">
              <Label>Disparador</Label>
              <select className="h-10 w-full rounded-md border border-line bg-surface px-3 text-body text-fg" value={form.trigger} onChange={(e) => setForm({ ...form, trigger: e.target.value })}>
                {Object.entries(TRIGGER_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>

            {form.trigger === 'schedule' && (
              <div className="space-y-1">
                <Label>Día</Label>
                <select className="h-10 w-full rounded-md border border-line bg-surface px-3 text-body text-fg" value={form.dayOfWeek} onChange={(e) => setForm({ ...form, dayOfWeek: e.target.value })}>
                  <option value="">Diario</option>
                  {DOW.map((d, i) => <option key={d} value={String(i)}>{d}</option>)}
                </select>
              </div>
            )}
            {(form.trigger === 'schedule' || form.trigger === 'low_stock') && (
              <div className="space-y-1">
                <Label>Hora</Label>
                <Input type="time" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} />
              </div>
            )}
            {form.trigger === 'visit' && (
              <div className="space-y-1 sm:col-span-3 rounded-md border border-line bg-surface px-3 py-2 text-small text-fg-muted">
                Se ejecuta el día de la visita del proveedor según su frecuencia (y sus adelantos/atrasos del calendario).
              </div>
            )}

            <div className="space-y-1 sm:col-span-3">
              <Label>Proveedores</Label>
              <div className="flex flex-wrap gap-2">
                {suppliers.map((s) => {
                  const disabled = form.trigger === 'visit' && s.frequencyType === 'none';
                  const checked = form.supplierIds.includes(s.id);
                  return (
                    <label key={s.id} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-small ${disabled ? 'border-line text-fg-subtle opacity-50' : checked ? 'border-primary text-fg' : 'border-line text-fg-muted'}`}>
                      <input type="checkbox" className="h-3.5 w-3.5" disabled={disabled} checked={checked} onChange={(e) => setForm({ ...form, supplierIds: e.target.checked ? [...form.supplierIds, s.id] : form.supplierIds.filter((x) => x !== s.id) })} />
                      {s.name}
                    </label>
                  );
                })}
              </div>
            </div>
            <div className="space-y-1"><Label>Lead time (días)</Label><Input type="number" min={0} value={form.leadDays} onChange={(e) => setForm({ ...form, leadDays: e.target.value })} /></div>
            <div className="space-y-1"><Label>Días de seguridad</Label><Input type="number" min={0} value={form.safetyDays} onChange={(e) => setForm({ ...form, safetyDays: e.target.value })} /></div>
            <div className="space-y-1"><Label>Ventana de ventas (días)</Label><Input type="number" min={1} max={365} value={form.windowDays} onChange={(e) => setForm({ ...form, windowDays: e.target.value })} /></div>
            <div className="space-y-1"><Label>Margen mínimo % (opcional)</Label><Input type="number" min={0} value={form.minMarginPct} onChange={(e) => setForm({ ...form, minMarginPct: e.target.value })} /></div>
            <div className="space-y-1 sm:col-span-2">
              <Label>Qué hace</Label>
              <select className="h-10 w-full rounded-md border border-line bg-surface px-3 text-body text-fg" value={form.action} onChange={(e) => setForm({ ...form, action: e.target.value })}>
                {Object.entries(ACTION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div className="flex items-end">
              <label className="flex items-center gap-2 text-small text-fg-muted"><input type="checkbox" className="h-4 w-4" checked={form.excludeNoSales} onChange={(e) => setForm({ ...form, excludeNoSales: e.target.checked })} />Excluir productos sin ventas</label>
            </div>
            <div className="flex items-end">
              <label className="flex items-center gap-2 text-small text-fg-muted"><input type="checkbox" className="h-4 w-4" checked={form.catchUpOnBoot} onChange={(e) => setForm({ ...form, catchUpOnBoot: e.target.checked })} />Ejecutar al arrancar si se pasó la hora (catch-up)</label>
            </div>
            <div className="sm:col-span-3"><Button onClick={() => void create()} disabled={saving}>{saving ? 'Guardando…' : 'Crear automatización'}</Button></div>
          </CardContent>
        </Card>
      )}

      {loading ? (
        <p className="text-body text-fg-muted">Cargando…</p>
      ) : list.length === 0 ? (
        <Card><CardContent className="py-8 text-center text-body text-fg-muted">Aún no hay automatizaciones. Crea la primera con «Nueva automatización».</CardContent></Card>
      ) : (
        <div className="space-y-3">
          {list.map((a) => {
            const cfg = cfgOf(a);
            const last = a.runs[0];
            return (
              <Card key={a.id}>
                <CardContent className="space-y-2 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-body font-medium text-fg">{a.name}</p>
                    {!a.active && <Badge>Pausada</Badge>}
                    <Badge>{TRIGGER_LABEL[a.trigger] ?? a.trigger}</Badge>
                    <span className="inline-flex items-center gap-1 text-small text-fg-subtle"><Clock className="h-3.5 w-3.5" />{scheduleLabel(a)}</span>
                    <span className="text-small text-fg-subtle">· {ACTION_LABEL[cfg.action ?? 'draft']}</span>
                  </div>
                  <p className="text-small text-fg-muted">
                    Proveedores: {a.suppliers.map((s) => s.name).join(', ') || '—'} · cobertura {Number(cfg.leadDays ?? 7) + Number(cfg.safetyDays ?? 7)} días · ventana {Number(cfg.windowDays ?? 30)} días
                    {cfg.minMarginPct != null ? ` · margen ≥ ${cfg.minMarginPct} %` : ''}{cfg.excludeNoSales ? ' · sin ventas excluidos' : ''}
                    {cfg.catchUpOnBoot === false ? ' · sin catch-up' : ''}
                  </p>
                  <p className="text-small text-fg-subtle">
                    {last ? `Última: ${new Date(last.triggeredAt).toLocaleString('es-MX')} · ${last.status}${last.orderId ? ` · pedido #${last.orderId}` : ''}${last.error ? ` · ${last.error}` : ''}` : 'Sin ejecuciones todavía'}
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button size="sm" variant="secondary" disabled={busy === a.id} onClick={() => void test(a)}><Eye className="mr-1 h-3.5 w-3.5" /> Probar</Button>
                    <Button size="sm" disabled={busy === a.id} onClick={() => void runNow(a)}><Play className="mr-1 h-3.5 w-3.5" /> Ejecutar ahora</Button>
                    <Button size="sm" variant="outline" onClick={() => void toggle(a)}>{a.active ? 'Pausar' : 'Activar'}</Button>
                    <Button size="sm" variant="ghost" onClick={() => void remove(a)}><Trash2 className="h-4 w-4 text-danger-400" /></Button>
                  </div>
                  {plan && plan.autoId === a.id && (
                    <div className="mt-2 rounded-md border border-line p-3">
                      <p className="mb-1 text-small font-medium text-fg">Propuesta (no se ha creado nada)</p>
                      {plan.warnings.map((w) => <p key={w} className="text-small text-warn-500">{w}</p>)}
                      {plan.plans.length === 0 ? (
                        <p className="text-small text-fg-muted">Nada que pedir con los datos de hoy.</p>
                      ) : plan.plans.map((p) => (
                        <div key={p.supplierName} className="mt-2">
                          <p className="text-small font-medium text-fg">{p.supplierName}</p>
                          {p.continuity && (
                            <p className="text-small text-fg-subtle">
                              <RefreshCw className="mr-1 inline h-3 w-3" />
                              Ventana del {p.continuity.dateFrom} ({p.continuity.windowDays} días){p.continuity.extended ? ' · extendida para no perder días' : ''} · {p.continuity.note}
                            </p>
                          )}
                          <ul className="mt-1 space-y-1">
                            {p.lines.map((l) => (
                              <li key={l.productId} className="text-small text-fg-muted">
                                <span className="text-fg">{l.name}</span> — {l.isBox
                                  ? `${l.orderQuantity ?? Math.ceil(l.quantity / (l.unitsPerBox || 1))} caja(s) de ${l.unitsPerBox} (${l.quantity} pzas)`
                                  : `${l.orderQuantity ?? l.quantity}`} · {l.explanation}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
