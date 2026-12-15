'use client';

// Automatizaciones de pedidos (DISENO-MEJORAS-13 §4.5) — ADMIN.
// Lista de tarjetas con probar/ejecutar/historial y alta con filtros y acción.

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Plus, Play, Eye, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

interface SupplierOpt { id: number; name: string; frequencyType: string }
interface Run { id: number; runKey: string; triggeredAt: string; status: string; orderId: number | null; error: string }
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
interface PlanLine { productId: number; name: string; quantity: number; explanation: string }
interface Plan { supplierName: string; lines: PlanLine[] }

const TRIGGER_LABEL: Record<string, string> = {
  low_stock: 'Stock bajo (al día)',
  visit: 'Visita del proveedor',
  schedule: 'Por calendario',
};
const ACTION_LABEL: Record<string, string> = {
  draft: 'Borrador (pedido pendiente, sin correo)',
  draft_email: 'Borrador + correo de nota de pedido',
  notify_only: 'Solo aviso (no crea pedido)',
};

export default function AutomatizacionesPage() {
  const [list, setList] = useState<Auto[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierOpt[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: '', supplierIds: [] as number[], trigger: 'low_stock', leadDays: '7', safetyDays: '7', minMarginPct: '', excludeNoSales: false, action: 'draft' });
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
          config: {
            leadDays: Number(form.leadDays),
            safetyDays: Number(form.safetyDays),
            minMarginPct: form.minMarginPct === '' ? undefined : Number(form.minMarginPct),
            excludeNoSales: form.excludeNoSales,
            action: form.action,
          },
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'No se pudo crear');
      toast.success('Automatización creada');
      setShowForm(false);
      setForm({ name: '', supplierIds: [], trigger: 'low_stock', leadDays: '7', safetyDays: '7', minMarginPct: '', excludeNoSales: false, action: 'draft' });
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
    if (!window.confirm(`¿Borrar la automatización «${a.name}»?`)) return;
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
    if (!window.confirm(`¿Ejecutar «${a.name}» ahora? Si ya corrió hoy no se duplica.`)) return;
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
      return JSON.parse(a.config || '{}') as { action?: string; leadDays?: number; safetyDays?: number; minMarginPct?: number; excludeNoSales?: boolean };
    } catch {
      return {};
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] font-semibold text-fg">Automatizaciones de pedidos</h1>
          <p className="text-[15px] text-fg-muted">Propone cuánto pedir por producto: venta media diaria × cobertura − stock − en camino. Probar no crea nada.</p>
        </div>
        <Button onClick={() => setShowForm((v) => !v)}>
          <Plus className="mr-1 h-4 w-4" /> Nueva automatización
        </Button>
      </div>

      {showForm && (
        <Card>
          <CardHeader>
            <CardTitle className="text-[17px]">Nueva automatización</CardTitle>
            <CardDescription>La cantidad se redondea a cajas si el producto se pide por caja.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1 sm:col-span-2"><Label>Nombre</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ej. Pedido semanal limpieza" /></div>
            <div className="space-y-1">
              <Label>Disparador</Label>
              <select className="h-10 w-full rounded-md border border-line bg-surface px-3 text-[14px] text-fg" value={form.trigger} onChange={(e) => setForm({ ...form, trigger: e.target.value })}>
                {Object.entries(TRIGGER_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div className="space-y-1 sm:col-span-3">
              <Label>Proveedores</Label>
              <div className="flex flex-wrap gap-2">
                {suppliers.map((s) => {
                  const disabled = form.trigger === 'visit' && s.frequencyType === 'none';
                  const checked = form.supplierIds.includes(s.id);
                  return (
                    <label key={s.id} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] ${disabled ? 'border-line text-fg-subtle opacity-50' : checked ? 'border-primary text-fg' : 'border-line text-fg-muted'}`}>
                      <input type="checkbox" className="h-3.5 w-3.5" disabled={disabled} checked={checked} onChange={(e) => setForm({ ...form, supplierIds: e.target.checked ? [...form.supplierIds, s.id] : form.supplierIds.filter((x) => x !== s.id) })} />
                      {s.name}
                    </label>
                  );
                })}
              </div>
            </div>
            <div className="space-y-1"><Label>Lead time (días)</Label><Input type="number" min={0} value={form.leadDays} onChange={(e) => setForm({ ...form, leadDays: e.target.value })} /></div>
            <div className="space-y-1"><Label>Días de seguridad</Label><Input type="number" min={0} value={form.safetyDays} onChange={(e) => setForm({ ...form, safetyDays: e.target.value })} /></div>
            <div className="space-y-1"><Label>Margen mínimo % (opcional)</Label><Input type="number" min={0} value={form.minMarginPct} onChange={(e) => setForm({ ...form, minMarginPct: e.target.value })} /></div>
            <div className="space-y-1 sm:col-span-2">
              <Label>Qué hace</Label>
              <select className="h-10 w-full rounded-md border border-line bg-surface px-3 text-[14px] text-fg" value={form.action} onChange={(e) => setForm({ ...form, action: e.target.value })}>
                {Object.entries(ACTION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div className="flex items-end">
              <label className="flex items-center gap-2 text-[13px] text-fg-muted"><input type="checkbox" className="h-4 w-4" checked={form.excludeNoSales} onChange={(e) => setForm({ ...form, excludeNoSales: e.target.checked })} />Excluir productos sin ventas</label>
            </div>
            <div className="sm:col-span-3"><Button onClick={() => void create()} disabled={saving}>{saving ? 'Guardando…' : 'Crear automatización'}</Button></div>
          </CardContent>
        </Card>
      )}

      {loading ? (
        <p className="text-[14px] text-fg-muted">Cargando…</p>
      ) : list.length === 0 ? (
        <Card><CardContent className="py-8 text-center text-[14px] text-fg-muted">Aún no hay automatizaciones. Crea la primera con «Nueva automatización».</CardContent></Card>
      ) : (
        <div className="space-y-3">
          {list.map((a) => {
            const cfg = cfgOf(a);
            const last = a.runs[0];
            return (
              <Card key={a.id}>
                <CardContent className="space-y-2 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[15px] font-medium text-fg">{a.name}</p>
                    {!a.active && <Badge>Pausada</Badge>}
                    <Badge>{TRIGGER_LABEL[a.trigger] ?? a.trigger}</Badge>
                    <span className="text-[12px] text-fg-subtle">{ACTION_LABEL[cfg.action ?? 'draft']}</span>
                  </div>
                  <p className="text-[13px] text-fg-muted">
                    Proveedores: {a.suppliers.map((s) => s.name).join(', ') || '—'} · cobertura {Number(cfg.leadDays ?? 7) + Number(cfg.safetyDays ?? 7)} días
                    {cfg.minMarginPct != null ? ` · margen ≥ ${cfg.minMarginPct} %` : ''}{cfg.excludeNoSales ? ' · sin ventas excluidos' : ''}
                  </p>
                  <p className="text-[12px] text-fg-subtle">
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
                      <p className="mb-1 text-[13px] font-medium text-fg">Propuesta (no se ha creado nada)</p>
                      {plan.warnings.map((w) => <p key={w} className="text-[12px] text-warn-500">{w}</p>)}
                      {plan.plans.length === 0 ? (
                        <p className="text-[13px] text-fg-muted">Nada que pedir con los datos de hoy.</p>
                      ) : plan.plans.map((p) => (
                        <div key={p.supplierName} className="mt-2">
                          <p className="text-[13px] font-medium text-fg">{p.supplierName}</p>
                          <ul className="mt-1 space-y-1">
                            {p.lines.map((l) => (
                              <li key={l.productId} className="text-[12px] text-fg-muted">
                                <span className="text-fg">{l.name}</span> — {l.quantity} · {l.explanation}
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
