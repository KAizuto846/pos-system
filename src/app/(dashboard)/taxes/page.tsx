'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import toast from 'react-hot-toast';
import {
 CalendarClock,
 ChevronDown,
 ChevronUp,
 Clock,
 Loader2,
 Percent,
 Play,
 Plus,
 RotateCcw,
 Save,
 ShieldCheck,
 Trash2,
 X,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import {
 Dialog,
 DialogContent,
 DialogDescription,
 DialogFooter,
 DialogHeader,
 DialogTitle,
} from '@/components/ui/dialog';
import { formatCurrency } from '@/lib/utils';

interface TaxConditionDraft {
  type: string;
  value: string;
}

interface TaxRuleDraft {
  id: number | null;
  name: string;
  percentage: string;
  applyTime: string;
  endTime: string;
  scope: string;
  scopeValue: string;
  durationHours: string;
  roundAmount: boolean;
  active: boolean;
  sortOrder: number;
  conditions: TaxConditionDraft[];
  // estado vivo (solo lectura, viene del servidor)
  liveActive?: boolean;
  status?: string;
  forcedUntil?: string | null;
  affectedCount?: number;
}

interface HistoryEntry {
  id: number;
  ruleId?: number | null;
  action: string;
  userName: string;
  note: string;
  at: string;
}

interface Supplier { id: number; name: string }
interface Department { id: number; name: string }

const SCOPE_LABELS: Record<string, string> = {
  ALL: 'Todos los productos',
  SUPPLIER: 'Solo un proveedor',
  DEPARTMENT: 'Solo un departamento',
  MIN_PRICE: 'Precio mayor o igual a…',
};

const CONDITION_LABELS: Record<string, string> = {
  MIN_TOTAL: 'Total de la venta',
  PAYMENT: 'Método de pago',
  HOUR_RANGE: 'Entre horas',
  DEPARTMENT: 'Incluye departamento',
  SUPPLIER: 'Incluye proveedor',
};

const ACTION_LABELS: Record<string, string> = {
  apply: 'Activado manualmente',
  revert: 'Revertido manualmente',
  schedule: 'Volvió a horario',
  config: 'Configuración guardada',
};

function parseConditions(raw: unknown): TaxConditionDraft[] {
  try {
    const parsed = Array.isArray(raw) ? raw : typeof raw === 'string' && raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.map((c: { type: string; value: unknown }) => ({
      type: c.type,
      value: c.value == null ? '' : String(c.value),
    }));
  } catch {
    return [];
  }
}

function emptyRule(sortOrder: number): TaxRuleDraft {
  return {
    id: null,
    name: '',
    percentage: '10',
    applyTime: '20:00',
    endTime: '',
    scope: 'ALL',
    scopeValue: '',
    durationHours: '',
    roundAmount: true,
    active: true,
    sortOrder,
    conditions: [],
    liveActive: false,
    status: 'schedule',
    affectedCount: 0,
  };
}

function describeCondition(cond: TaxConditionDraft, suppliers: Supplier[], departments: Department[], paymentMethods: { id: number; name: string }[]): string {
  if (cond.type === 'MIN_TOTAL') return `venta ≥ ${formatCurrency(Number(cond.value) || 0)}`;
  if (cond.type === 'PAYMENT') {
    const pm = paymentMethods.find((p) => String(p.id) === String(cond.value));
    return `pago con ${pm?.name || 'método'}`;
  }
  if (cond.type === 'HOUR_RANGE') {
    const [a, b] = String(cond.value).split('-');
    return `entre ${a || '--:--'} y ${b || '--:--'}`;
  }
  if (cond.type === 'DEPARTMENT') {
    const d = departments.find((x) => String(x.id) === String(cond.value));
    return `incluye ${d?.name || 'departamento'}`;
  }
  if (cond.type === 'SUPPLIER') {
    const s = suppliers.find((x) => String(x.id) === String(cond.value));
    return `incluye ${s?.name || 'proveedor'}`;
  }
  return cond.type;
}

function describeScope(rule: TaxRuleDraft, suppliers: Supplier[], departments: Department[]): string {
  if (rule.scope === 'SUPPLIER') {
    const s = suppliers.find((x) => String(x.id) === String(rule.scopeValue));
    return s ? `proveedor ${s.name}` : 'un proveedor';
  }
  if (rule.scope === 'DEPARTMENT') {
    const d = departments.find((x) => String(x.id) === String(rule.scopeValue));
    return d ? `departamento ${d.name}` : 'un departamento';
  }
  if (rule.scope === 'MIN_PRICE') return `precio ≥ ${formatCurrency(Number(rule.scopeValue) || 0)}`;
  return 'todos los productos';
}

function describeSchedule(rule: TaxRuleDraft): string {
  if (rule.status === 'forced_on') return 'manual · activado ahora';
  if (rule.endTime) return `${rule.applyTime} – ${rule.endTime}`;
  return `desde las ${rule.applyTime}`;
}

export default function TaxesPage() {
  const { data: session, status } = useSession();
  const isAdmin = status === 'authenticated' && session?.user?.role === 'ADMIN';

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [acting, setActing] = useState<string | null>(null);
  const [rules, setRules] = useState<TaxRuleDraft[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<TaxRuleDraft | null>(null);

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<{ id: number; name: string }[]>([]);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/tax/config');
      if (!res.ok) throw new Error('Error');
      const data = await res.json();
      const rawRules: Array<Record<string, unknown>> = Array.isArray(data.rules)
        ? data.rules
        : data.rule
          ? [data.rule]
          : [];
      const affected: Record<string, number> = data.affected || {};
      const statusByRule = new Map<number, { active: boolean; status: string; forcedUntil?: string | null }>();
      // El estado vivo por regla viene de /api/tax/status (rules[]).
      try {
        const statusRes = await fetch('/api/tax/status');
        if (statusRes.ok) {
          const state = await statusRes.json();
          const live: Array<{ id: number; active: boolean; status: string; forcedUntil?: string | null }> = Array.isArray(state.rules) ? state.rules : [];
          for (const r of live) statusByRule.set(r.id, r);
        }
      } catch { /* el badge global se mantiene con lo guardado */ }

      const drafts: TaxRuleDraft[] = rawRules.map((r, i) => {
        const id = Number(r.id);
        const live = statusByRule.get(id);
        return {
          id: Number.isFinite(id) ? id : null,
          name: String(r.name || ''),
          percentage: String(r.percentage ?? ''),
          applyTime: String(r.applyTime || '20:00'),
          endTime: String(r.endTime || ''),
          scope: String(r.scope || 'ALL'),
          scopeValue: r.scopeValue != null ? String(r.scopeValue) : '',
          durationHours: r.durationHours != null ? String(r.durationHours) : '',
 roundAmount: r.roundAmount !== false,
          active: Boolean(r.active),
          sortOrder: Number(r.sortOrder ?? i + 1),
          conditions: parseConditions(r.taxConditions),
          liveActive: live?.active ?? false,
          status: live?.status ?? String(r.status || 'schedule'),
          forcedUntil: live?.forcedUntil ?? (r.forcedUntil ? String(r.forcedUntil) : null),
          affectedCount: Number(affected[String(id)] ?? affected[id] ?? 0),
        };
      });

      setRules(drafts.length ? drafts : [emptyRule(1)]);
      setOpenId(drafts[0] ? String(drafts[0].id ?? 'new-0') : 'new-0');
      setHistory(Array.isArray(data.history) ? data.history : []);
    } catch {
      setRules([emptyRule(1)]);
      setOpenId('new-0');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    load();
    fetch('/api/suppliers').then((r) => (r.ok ? r.json() : [])).then((d) => setSuppliers(Array.isArray(d) ? d : [])).catch(() => {});
    fetch('/api/departments').then((r) => (r.ok ? r.json() : [])).then((d) => setDepartments(Array.isArray(d) ? d : [])).catch(() => {});
    fetch('/api/payment-methods').then((r) => (r.ok ? r.json() : [])).then((d) => setPaymentMethods(Array.isArray(d) ? d : [])).catch(() => {});
  }, [isAdmin, load]);

  const updateRule = (index: number, patch: Partial<TaxRuleDraft>) => {
    setRules((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  };

  const updateCondition = (ruleIndex: number, condIndex: number, patch: Partial<TaxConditionDraft>) => {
    setRules((prev) => prev.map((r, i) => {
      if (i !== ruleIndex) return r;
      const conditions = r.conditions.map((c, j) => (j === condIndex ? { ...c, ...patch } : c));
      return { ...r, conditions };
    }));
  };

  const validateRules = (): string | null => {
    for (let i = 0; i < rules.length; i++) {
      const r = rules[i];
      const pct = Number(r.percentage);
      if (!Number.isFinite(pct) || pct < 0 || pct > 1000) return `Revisa el porcentaje de la regla ${i + 1}.`;
      if (!/^\d{2}:\d{2}$/.test(r.applyTime)) return `Revisa la hora de inicio de la regla ${i + 1}.`;
      if (r.endTime && !/^\d{2}:\d{2}$/.test(r.endTime)) return `Revisa la hora de fin de la regla ${i + 1}.`;
      if ((r.scope === 'SUPPLIER' || r.scope === 'DEPARTMENT') && !r.scopeValue) return `Elige el ${r.scope === 'SUPPLIER' ? 'proveedor' : 'departamento'} de la regla ${i + 1}.`;
      for (const c of r.conditions) {
        if (c.type === 'HOUR_RANGE') {
          const [a, b] = String(c.value).split('-');
          if (!a || !b) return `Completa el rango de horas en la regla ${i + 1}.`;
        } else if (!c.value) {
          return `Completa todas las condiciones de la regla ${i + 1}.`;
        }
      }
    }
    return null;
  };

  const handleSaveAll = async () => {
    const error = validateRules();
    if (error) { toast.error(error); return; }
    setSaving(true);
    try {
      const payload = {
        rules: rules.map((r, i) => ({
          id: r.id ?? undefined,
          name: r.name.trim(),
          percentage: Number(r.percentage) || 0,
          applyTime: r.applyTime,
          endTime: r.endTime,
          scope: r.scope,
          scopeValue: r.scope === 'MIN_PRICE' ? Number(r.scopeValue) || 0 : r.scopeValue ? Number(r.scopeValue) : null,
          durationHours: r.durationHours === '' ? null : Number(r.durationHours) || null,
          roundAmount: r.roundAmount,
          taxConditions: r.conditions.filter((c) => c.value !== ''),
          active: r.active,
          sortOrder: i + 1,
        })),
      };
      const res = await fetch('/api/tax/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error al guardar');
      toast.success('Impuestos guardados');
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al guardar');
    } finally {
      setSaving(false);
    }
  };

  const handleAction = async (rule: TaxRuleDraft, action: string) => {
    if (!rule.id) { toast.error('Primero guarda la regla'); return; }
    setActing(`${rule.id}:${action}`);
    try {
      const res = await fetch('/api/tax/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ruleId: rule.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error');
      toast.success(action === 'apply' ? 'Impuesto activado' : action === 'revert' ? 'Impuesto revertido' : 'Volvió al horario automático');
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error');
    } finally {
      setActing(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget?.id) return;
    setActing(`delete:${deleteTarget.id}`);
    try {
      const res = await fetch(`/api/tax/config?id=${deleteTarget.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error al eliminar');
      toast.success('Impuesto eliminado');
      setDeleteTarget(null);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al eliminar');
    } finally {
      setActing(null);
    }
  };

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface">
        <div className="space-y-4 text-center">
          <div className="mx-auto h-12 w-12 animate-pulse rounded-full bg-surface" />
          <div className="mx-auto h-4 w-48 animate-pulse rounded-md bg-surface" />
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface p-6">
        <div className="max-w-sm rounded-lg border border-line bg-surface p-6 text-center">
          <ShieldCheck className="mx-auto h-8 w-8 text-danger-600" />
          <h2 className="mt-3 text-lg font-semibold text-fg">Solo administradores</h2>
          <p className="mt-1 text-sm text-fg-muted">Esta página es exclusiva del rol administrador.</p>
        </div>
      </div>
    );
  }

  const activeNow = rules.filter((r) => r.liveActive).length;
  const activeEnabled = rules.filter((r) => r.active).length;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-6">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-strong/10 text-brand-strong">
          <Percent className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-semibold text-fg">Impuestos</h1>
          <p className="text-sm text-fg-muted">Recargos que se suman al precio según horario, productos y condiciones de la venta</p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {loading ? (
            <Badge variant="outline" className="border-line text-fg-muted"><Loader2 className="h-3 w-3 animate-spin mr-1" />Cargando</Badge>
          ) : activeNow > 0 ? (
            <Badge className="bg-warn-600 text-white">{activeNow} activo{activeNow === 1 ? '' : 's'} ahora</Badge>
          ) : (
            <Badge variant="outline" className="border-line text-fg-muted">Ninguno activo ahora</Badge>
          )}
          <Badge variant="outline" className="border-line text-fg-muted">{activeEnabled} habilitados</Badge>
        </div>
      </div>

      <p className="rounded-lg border border-line bg-surface px-4 py-3 text-sm text-fg-muted">
        Cada impuesto se cobra solo si está dentro de su horario, el producto cumple su alcance y la venta cumple todas sus condiciones.
        Si dos impuestos aplican a la misma venta, <span className="font-medium text-fg">se suman</span> (uno tras otro, redondeando hacia arriba).
        El precio base del producto nunca cambia.
      </p>

      <div className="space-y-4">
        {rules.map((rule, index) => {
          const key = String(rule.id ?? `new-${index}`);
          const open = openId === key;
          const pct = Number(rule.percentage) || 0;
          const condSummary = rule.conditions.length
            ? rule.conditions.map((c) => describeCondition(c, suppliers, departments, paymentMethods)).join(' · ')
            : 'sin condiciones';
          return (
            <Card key={key} className="border-line bg-surface">
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center gap-3">
                  <Badge variant="outline" className="border-line text-fg-muted">#{index + 1}</Badge>
                  <div className="min-w-0 flex-1">
                    <CardTitle className="truncate text-base text-fg">
                      {rule.name.trim() || `Impuesto ${index + 1}`}
                      <span className="ml-2 font-semibold text-warn-700">+{pct}%</span>
                    </CardTitle>
                    <CardDescription className="mt-0.5">
                      {describeSchedule(rule)} · {describeScope(rule, suppliers, departments)} · {condSummary}
                    </CardDescription>
                  </div>
                  {rule.liveActive ? (
                    <Badge className="bg-warn-600 text-white">Activo ahora</Badge>
                  ) : rule.active ? (
                    <Badge variant="outline" className="border-line text-fg-muted">En horario</Badge>
                  ) : (
                    <Badge variant="outline" className="border-line text-fg-muted">Apagado</Badge>
                  )}
                  <div className="flex items-center gap-1">
                    <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={() => setOpenId(open ? null : key)} aria-label={open ? 'Contraer' : 'Editar'}>
                      {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    </Button>
                    {rule.id && (
                      <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-danger-600 hover:bg-danger-50" onClick={() => setDeleteTarget(rule)} aria-label="Eliminar impuesto">
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>
              </CardHeader>

              {open && (
                <CardContent className="space-y-5 border-t border-line pt-4">
                  <div className="grid gap-4 md:grid-cols-4">
                    <div className="space-y-2">
                      <Label htmlFor={`name-${key}`}>Nombre</Label>
                      <Input id={`name-${key}`} value={rule.name} onChange={(e) => updateRule(index, { name: e.target.value })} placeholder={`Impuesto ${index + 1}`} />
                      <p className="text-caption text-fg-subtle">Se muestra en el POS y en el ticket.</p>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`pct-${key}`}>Aumento (%)</Label>
                      <Input id={`pct-${key}`} type="number" min="0" max="1000" step="0.5" value={rule.percentage} onChange={(e) => updateRule(index, { percentage: e.target.value })} />
                      <p className="text-caption text-fg-subtle">{formatCurrency(100)} → <span className="font-medium text-fg">{formatCurrency(rule.roundAmount ? Math.ceil(100 * (1 + pct / 100)) : Math.round(100 * (1 + pct / 100) * 100) / 100)}</span> de ejemplo</p>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`time-${key}`}>Desde</Label>
                      <div className="flex items-center gap-2">
                        <Clock className="h-4 w-4 text-fg-subtle" />
                        <Input id={`time-${key}`} type="time" value={rule.applyTime} onChange={(e) => updateRule(index, { applyTime: e.target.value })} />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`end-${key}`}>Hasta (opcional)</Label>
                      <div className="flex items-center gap-2">
                        <Clock className="h-4 w-4 text-fg-subtle" />
                        <Input id={`end-${key}`} type="time" value={rule.endTime} onChange={(e) => updateRule(index, { endTime: e.target.value })} />
                      </div>
                      <p className="text-caption text-fg-subtle">Vacío = desde esa hora en adelante.</p>
                    </div>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label>Duración al activar manualmente (horas, opcional)</Label>
                      <Input type="number" min="0.5" step="0.5" value={rule.durationHours} onChange={(e) => updateRule(index, { durationHours: e.target.value })} placeholder="Ej. 4" />
                      <p className="text-caption text-fg-subtle">Solo aplica con “Aplicar ahora”: el impuesto expira solo tras esas horas.</p>
                    </div>
                    <div className="flex items-end justify-between gap-3 rounded-lg border border-line bg-canvas px-4 py-3">
                    <div>
                    <p className="text-sm font-medium text-fg">Regla habilitada</p>
                    <p className="text-xs text-fg-muted">Apagada no cobra nunca, aunque el horario llegue.</p>
                    </div>
                    <Switch checked={rule.active} onCheckedChange={(v) => updateRule(index, { active: v })} aria-label="Regla habilitada" />
                    </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-canvas px-4 py-3">
                    <div>
                    <p className="text-sm font-medium text-fg">Redondear cantidad</p>
                    <p className="text-xs text-fg-muted">
                    {rule.roundAmount
                    ? 'El precio con impuesto se redondea hacia arriba al peso completo.'
                    : 'El precio con impuesto se cobra exacto a 2 decimales, sin redondear.'}
                    </p>
                    </div>
                    <Switch checked={rule.roundAmount} onCheckedChange={(v) => updateRule(index, { roundAmount: v })} aria-label="Redondear cantidad" />
                    </div>

                  <div className="space-y-2">
                    <Label>Se aplica a estos productos</Label>
                    <div className="flex flex-wrap gap-2">
                      {(Object.keys(SCOPE_LABELS) as string[]).map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => updateRule(index, { scope: s, scopeValue: s === 'MIN_PRICE' ? rule.scopeValue : '' })}
                          className={s === rule.scope
                            ? 'rounded-md border border-primary bg-primary/20 px-3 py-1.5 text-xs font-medium text-primary'
                            : 'rounded-md border border-line px-3 py-1.5 text-xs font-medium text-fg-muted hover:border-fg-muted'}
                        >
                          {SCOPE_LABELS[s]}
                        </button>
                      ))}
                    </div>
                    {rule.scope === 'SUPPLIER' && (
                      <Select value={rule.scopeValue || undefined} onValueChange={(v) => updateRule(index, { scopeValue: v })}>
                        <SelectTrigger className="w-full md:w-72"><SelectValue placeholder="Selecciona el proveedor" /></SelectTrigger>
                        <SelectContent>
                          {suppliers.length === 0 && <SelectItem value="none" disabled>No hay proveedores</SelectItem>}
                          {suppliers.map((s) => <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    )}
                    {rule.scope === 'DEPARTMENT' && (
                      <Select value={rule.scopeValue || undefined} onValueChange={(v) => updateRule(index, { scopeValue: v })}>
                        <SelectTrigger className="w-full md:w-72"><SelectValue placeholder="Selecciona el departamento" /></SelectTrigger>
                        <SelectContent>
                          {departments.length === 0 && <SelectItem value="none" disabled>No hay departamentos</SelectItem>}
                          {departments.map((d) => <SelectItem key={d.id} value={String(d.id)}>{d.name}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    )}
                    {rule.scope === 'MIN_PRICE' && (
                      <div className="flex max-w-xs items-center gap-2">
                        <span className="text-fg-muted">$</span>
                        <Input type="number" min="0" value={rule.scopeValue} onChange={(e) => updateRule(index, { scopeValue: e.target.value })} placeholder="Precio mínimo" />
                      </div>
                    )}
                    <p className="text-caption text-fg-subtle">
                      {rule.affectedCount ? `${rule.affectedCount} productos en este alcance.` : 'El alcance se calcula al guardar.'}
                    </p>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <Label>Condiciones de la venta</Label>
                        <p className="mt-0.5 text-small text-fg-subtle">Se cobra solo si se cumplen todas. Sin condiciones = aplica a toda venta del alcance.</p>
                      </div>
                      <Button type="button" variant="outline" size="sm" disabled={rule.conditions.length >= 10}
                        onClick={() => updateRule(index, { conditions: [...rule.conditions, { type: 'MIN_TOTAL', value: '' }] })}>
                        <Plus className="mr-1.5 h-3.5 w-3.5" /> Agregar condición
                      </Button>
                    </div>

                    {rule.conditions.length === 0 ? (
                      <p className="rounded-md border border-dashed border-line px-4 py-3 text-small text-fg-subtle">
                        Sin condiciones extra: aplica a todas las ventas de su alcance en su horario.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {rule.conditions.map((cond, ci) => (
                          <div key={ci} className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-canvas p-3">
                            <span className="text-xs font-medium text-fg-subtle">Solo si…</span>
                            <Select value={cond.type} onValueChange={(v) => updateCondition(index, ci, { type: v, value: '' })}>
                              <SelectTrigger className="w-full sm:w-56"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                {Object.entries(CONDITION_LABELS).map(([value, label]) => (
                                  <SelectItem key={value} value={value}>{label}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>

                            {cond.type === 'MIN_TOTAL' && (
                              <div className="flex min-w-40 flex-1 items-center gap-2">
                                <span className="text-fg-muted">$</span>
                                <Input type="number" min="0" step="0.5" placeholder="500" value={cond.value} onChange={(e) => updateCondition(index, ci, { value: e.target.value })} className="flex-1" />
                                <span className="text-xs text-fg-subtle">o más</span>
                              </div>
                            )}
                            {cond.type === 'PAYMENT' && (
                              <Select value={cond.value || undefined} onValueChange={(v) => updateCondition(index, ci, { value: v })}>
                                <SelectTrigger className="min-w-40 flex-1"><SelectValue placeholder="Selecciona el método" /></SelectTrigger>
                                <SelectContent>
                                  {paymentMethods.length === 0 && <SelectItem value="none" disabled>No hay métodos</SelectItem>}
                                  {paymentMethods.map((pm) => <SelectItem key={pm.id} value={String(pm.id)}>{pm.name}</SelectItem>)}
                                </SelectContent>
                              </Select>
                            )}
                            {cond.type === 'HOUR_RANGE' && (
                              <div className="flex flex-1 items-center gap-2">
                                <Input type="time" value={cond.value.split('-')[0] || ''} className="w-28" onChange={(e) => { const end = cond.value.split('-')[1] || ''; updateCondition(index, ci, { value: `${e.target.value}-${end}` }); }} />
                                <span className="text-fg-subtle">a</span>
                                <Input type="time" value={cond.value.split('-')[1] || ''} className="w-28" onChange={(e) => { const start = cond.value.split('-')[0] || ''; updateCondition(index, ci, { value: `${start}-${e.target.value}` }); }} />
                              </div>
                            )}
                            {(cond.type === 'DEPARTMENT' || cond.type === 'SUPPLIER') && (
                              <Select value={cond.value || undefined} onValueChange={(v) => updateCondition(index, ci, { value: v })}>
                                <SelectTrigger className="min-w-40 flex-1"><SelectValue placeholder={cond.type === 'DEPARTMENT' ? 'Selecciona el departamento' : 'Selecciona el proveedor'} /></SelectTrigger>
                                <SelectContent>
                                  {cond.type === 'DEPARTMENT'
                                    ? departments.map((d) => <SelectItem key={d.id} value={String(d.id)}>{d.name}</SelectItem>)
                                    : suppliers.map((s) => <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>)}
                                </SelectContent>
                              </Select>
                            )}

                            <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-danger-600 hover:bg-danger-50"
                              title="Quitar condición" aria-label="Quitar condición"
                              onClick={() => updateRule(index, { conditions: rule.conditions.filter((_, j) => j !== ci) })}>
                              <X className="h-4 w-4" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-lg border border-line bg-surface/60 px-4 py-3 text-sm text-fg-muted">
                    <span className="font-medium text-fg">Resumen:</span> +{pct}% · {describeSchedule(rule)} · {describeScope(rule, suppliers, departments)} · {condSummary}.
                    {rule.affectedCount ? <> Afecta a <span className="font-medium text-fg">{rule.affectedCount} productos</span>.</> : null}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button type="button" onClick={() => handleAction(rule, 'apply')} disabled={acting !== null || !rule.id || rule.status === 'forced_on'}>
                      {acting === `${rule.id}:apply` ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Play className="h-4 w-4 mr-2" />}
                      Aplicar ahora
                    </Button>
                    <Button type="button" variant="destructive" onClick={() => handleAction(rule, 'revert')} disabled={acting !== null || !rule.id || rule.status === 'forced_off'}>
                      {acting === `${rule.id}:revert` ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <RotateCcw className="h-4 w-4 mr-2" />}
                      Revertir (precios base)
                    </Button>
                    <Button type="button" variant="outline" onClick={() => handleAction(rule, 'schedule')} disabled={acting !== null || !rule.id || rule.status === 'schedule'}>
                      {acting === `${rule.id}:schedule` ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <CalendarClock className="h-4 w-4 mr-2" />}
                      Volver a horario
                    </Button>
                    {!rule.id && <span className="self-center text-xs text-fg-subtle">Guarda primero para usar acciones manuales.</span>}
                    {rule.status === 'forced_on' && <Badge className="bg-warn-600 text-white self-center">Activado manualmente</Badge>}
                    {rule.status === 'forced_off' && <Badge variant="outline" className="border-warn-300 text-warn-700 self-center">Revertido manualmente</Badge>}
                  </div>
                </CardContent>
              )}
            </Card>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" onClick={() => { const next = emptyRule(rules.length + 1); setRules([...rules, next]); setOpenId(`new-${rules.length}`); }}>
          <Plus className="mr-2 h-4 w-4" /> Agregar impuesto
        </Button>
        <Button type="button" onClick={handleSaveAll} disabled={saving || loading}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Save className="h-4 w-4 mr-2" />}
          Guardar todos
        </Button>
        <span className="text-xs text-fg-subtle">El orden de la lista es el orden en que se aplican.</span>
      </div>

      <Card className="border-line bg-surface">
        <CardHeader className="pb-3">
          <CardTitle className="text-lg text-fg flex items-center gap-2">
            <Clock className="h-5 w-5 text-fg-muted" />
            Historial
          </CardTitle>
        </CardHeader>
        <CardContent>
          {history.length === 0 ? (
            <p className="text-sm text-fg-subtle">Sin registros todavía.</p>
          ) : (
            <div className="divide-y divide-line/60">
              {history.map((h) => (
                <div key={h.id} className="flex items-center justify-between gap-4 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm text-fg">{ACTION_LABELS[h.action] || h.action}</p>
                    <p className="truncate text-xs text-fg-subtle">{h.note}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-xs text-fg-muted">{new Date(h.at).toLocaleString('es-MX')}</p>
                    <p className="text-xs text-fg-subtle">{h.userName}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!deleteTarget} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Eliminar impuesto</DialogTitle>
            <DialogDescription>
              Se eliminará “{deleteTarget?.name.trim() || 'este impuesto'}” (+{deleteTarget ? Number(deleteTarget.percentage) || 0 : 0}%).
              Las ventas ya cobradas no cambian; el total de impuestos de turnos pasados se conserva.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>Cancelar</Button>
            <Button type="button" variant="destructive" onClick={handleDelete} disabled={acting !== null}>
              {acting?.startsWith('delete:') ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Trash2 className="h-4 w-4 mr-2" />}
              Eliminar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
