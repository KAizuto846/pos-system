'use client';
import { useConfirm } from '@/components/ui/confirm-dialog';

// Ventana de descuentos (DISENO-MEJORAS-13 §9.4) — ADMIN. Lista de reglas con
// su uso del mes, interruptor activo/pausado, alta y borrado. El cálculo lo
// hace el motor (src/lib/pricing.ts) vía /api/pricing/preview.

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

interface RuleRow {
  id: number;
  name: string;
  active: boolean;
  kind: string;
  value: string;
  scope: string;
  scopeIds: string;
  conditions: string;
  autoApply: boolean;
 cashierAllowed: boolean;
  couponCode: string | null;
  maxDiscountAmount: number | null;
  priority: number;
  stackable: boolean;
  monthUses: number;
  monthAmount: number;
}

const KIND_LABEL: Record<string, string> = {
  percent: 'Porcentaje',
  fixed: 'Monto fijo',
  price: 'Precio fijo',
  bogo: '2×1 / N×M',
  pack: 'Lleva N paga M',
};
const SCOPE_LABEL: Record<string, string> = {
  all: 'Todo el catálogo',
  product: 'Productos',
  department: 'Departamento',
  supplier: 'Proveedor',
  tier: 'Nivel de cliente',
  cart: 'Todo el carrito',
};

const money = (n: number) => '$' + (n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function DescuentosSection() {
 const confirm = useConfirm();
  const [rules, setRules] = useState<RuleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: '', kind: 'percent', value: '10', scope: 'all', scopeIds: '', couponCode: '', priority: '0', autoApply: true, cashierAllowed: true, stackable: true });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/discounts', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Error al cargar');
      setRules(Array.isArray(data.rules) ? data.rules : []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al cargar');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const toggle = async (r: RuleRow) => {
    const res = await fetch(`/api/discounts/${r.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: !r.active }),
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      toast.error(d.error || 'No se pudo cambiar');
      return;
    }
    void load();
  };

  const remove = async (r: RuleRow) => {
    if (!(await confirm({ title: `¿Borrar la regla «${r.name}»?`, body: 'Los descuentos ya dados se conservan.', confirmLabel: 'Borrar regla', destructive: true }))) return;
    const res = await fetch(`/api/discounts/${r.id}`, { method: 'DELETE' });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      toast.error(d.error || 'No se pudo borrar');
      return;
    }
    toast.success('Regla borrada');
    void load();
  };

  const create = async () => {
    setSaving(true);
    try {
      const scopeIds = form.scopeIds.split(',').map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n > 0);
      const res = await fetch('/api/discounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name,
          kind: form.kind,
          value: form.value,
          scope: form.scope,
          scopeIds,
          couponCode: form.couponCode || null,
          priority: Number(form.priority) || 0,
          autoApply: form.autoApply,
 cashierAllowed: form.cashierAllowed,
          stackable: form.stackable,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'No se pudo crear la regla');
      toast.success('Regla creada');
      setForm({ name: '', kind: 'percent', value: '10', scope: 'all', scopeIds: '', couponCode: '', priority: '0', autoApply: true, cashierAllowed: true, stackable: true });
      setShowForm(false);
      void load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al crear');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-title font-semibold text-fg">Descuentos</h2>
          <p className="text-body text-fg-muted">Reglas que el motor aplica en orden: prioridad mayor primero, luego monto mayor.</p>
        </div>
        <Button onClick={() => setShowForm((v) => !v)}>
          <Plus className="mr-1 h-4 w-4" /> Nueva regla
        </Button>
      </div>

      {showForm && (
        <Card>
          <CardHeader>
            <CardTitle className="text-body">Nueva regla</CardTitle>
            <CardDescription>El servidor rechaza la regla si deja algún producto por debajo de su costo.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1 sm:col-span-2"><Label>Nombre</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ej. 10% en limpieza lunes a jueves" /></div>
            <div className="space-y-1">
              <Label>Tipo</Label>
              <select className="h-10 w-full rounded-md border border-line bg-surface px-3 text-body text-fg" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
                {Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div className="space-y-1"><Label>Valor</Label><Input value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} placeholder="10 · 50 · 2x1" /></div>
            <div className="space-y-1">
              <Label>Alcance</Label>
              <select className="h-10 w-full rounded-md border border-line bg-surface px-3 text-body text-fg" value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value })}>
                {Object.entries(SCOPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div className="space-y-1"><Label>IDs del alcance</Label><Input value={form.scopeIds} onChange={(e) => setForm({ ...form, scopeIds: e.target.value })} placeholder="3, 7 (si aplica)" /></div>
            <div className="space-y-1"><Label>Cupón (opcional)</Label><Input value={form.couponCode} onChange={(e) => setForm({ ...form, couponCode: e.target.value.toUpperCase() })} placeholder="AHORRA10" /></div>
            <div className="space-y-1"><Label>Prioridad</Label><Input type="number" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} /></div>
            <div className="flex items-end gap-4 sm:col-span-2">
              <label className="flex items-center gap-2 text-small text-fg-muted"><input type="checkbox" className="h-4 w-4" checked={form.autoApply} onChange={(e) => setForm({ ...form, autoApply: e.target.checked })} />Se aplica sola</label>
<label className="flex items-center gap-2 text-small text-fg-muted"><input type="checkbox" className="h-4 w-4" checked={form.cashierAllowed} onChange={(e) => setForm({ ...form, cashierAllowed: e.target.checked })} />Cajeros pueden aplicarla</label>
              <label className="flex items-center gap-2 text-small text-fg-muted"><input type="checkbox" className="h-4 w-4" checked={form.stackable} onChange={(e) => setForm({ ...form, stackable: e.target.checked })} />Acumulable</label>
            </div>
            <div className="flex items-end sm:col-span-3">
              <Button onClick={() => void create()} disabled={saving}>{saving ? 'Guardando…' : 'Crear regla'}</Button>
            </div>
          </CardContent>
        </Card>
      )}

      {loading ? (
        <p className="text-body text-fg-muted">Cargando reglas…</p>
      ) : rules.length === 0 ? (
        <Card><CardContent className="py-8 text-center text-body text-fg-muted">Aún no hay reglas de descuento. Crea la primera con «Nueva regla».</CardContent></Card>
      ) : (
        <div className="space-y-2">
          {rules.map((r) => (
            <Card key={r.id}>
              <CardContent className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-body font-medium text-fg">{r.name}</p>
                    {!r.active && <Badge>Pausada</Badge>}
                    {r.couponCode && <Badge>{r.couponCode}</Badge>}
                  </div>
                  <p className="text-small text-fg-muted">
                    {KIND_LABEL[r.kind] ?? r.kind} · {r.value} · {SCOPE_LABEL[r.scope] ?? r.scope} · prioridad {r.priority}
                    {r.autoApply ? ' · automática' : ' · manual'}{r.cashierAllowed === false ? ' · solo admin' : ''} · {r.stackable ? 'acumulable' : 'no acumulable'}
                    {r.maxDiscountAmount != null ? ` · tope ${money(r.maxDiscountAmount)}` : ''}
                  </p>
                  <p className="text-small text-fg-subtle">Este mes: {r.monthUses} veces · {money(r.monthAmount)}</p>
                </div>
                <Button variant="secondary" size="sm" onClick={() => void toggle(r)}>{r.active ? 'Pausar' : 'Activar'}</Button>
                <Button variant="ghost" size="icon" onClick={() => void remove(r)} title="Borrar" aria-label="Borrar descuento"><Trash2 className="h-4 w-4 text-danger-400" /></Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
