'use client';

// Niveles de cliente (DISENO-MEJORAS-13 §10.4) — solo ADMIN.
// Una sola fuente para umbrales, % de descuento y tope de margen: lo que se
// guarda aquí es lo que usan el POS (descuento) y Ventas (ascenso de nivel).

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Plus, Save, RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

type TierRow = {
  id?: number;
  key: string;
  label: string;
  minPurchases: number | null;
  minSpent: number | null;
  discountPercent: number;
  marginFloorPct: number;
  color: string;
  sortOrder: number;
  active: boolean;
  isDefault: boolean;
};

export default function NivelesPage() {
  const [tiers, setTiers] = useState<TierRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/loyalty/tiers');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Error al cargar niveles');
      setTiers(Array.isArray(data.tiers) ? data.tiers : []);
      setDirty(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al cargar niveles');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const update = (index: number, patch: Partial<TierRow>) => {
    setTiers((prev) => prev.map((t, i) => (i === index ? { ...t, ...patch } : t)));
    setDirty(true);
  };

  const addTier = () => {
    const n = tiers.length + 1;
    setTiers((prev) => [
      ...prev,
      {
        key: `nivel-${n}`,
        label: `Nivel ${n}`,
        minPurchases: 0,
        minSpent: null,
        discountPercent: 5,
        marginFloorPct: 33.33,
        color: '',
        sortOrder: n,
        active: true,
        isDefault: false,
      },
    ]);
    setDirty(true);
  };

  const removeTier = (index: number) => {
    const tier = tiers[index];
    if (tier.isDefault) {
      toast.error('No se puede quitar el nivel predeterminado');
      return;
    }
    setTiers((prev) => prev.filter((_, i) => i !== index));
    setDirty(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/loyalty/tiers', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tiers }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Error al guardar');
      setTiers(Array.isArray(data.tiers) ? data.tiers : tiers);
      setDirty(false);
      toast.success('Niveles guardados');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al guardar');
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    if (!confirm('¿Restablecer los niveles a los valores de fábrica (Bronce 10%, Plata 20%, Oro 33.33%)?')) return;
    setSaving(true);
    try {
      const res = await fetch('/api/loyalty/tiers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Error al restablecer');
      setTiers(Array.isArray(data.tiers) ? data.tiers : []);
      setDirty(false);
      toast.success('Niveles restablecidos');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al restablecer');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] font-semibold text-fg">Niveles de cliente</h1>
          <p className="text-[15px] text-fg-muted">
            Definen el descuento de fidelización del POS y el ascenso de nivel en Ventas.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={addTier} disabled={saving}>
            <Plus className="mr-1 h-4 w-4" /> Agregar nivel
          </Button>
          <Button variant="secondary" onClick={reset} disabled={saving}>
            <RotateCcw className="mr-1 h-4 w-4" /> Restablecer
          </Button>
          <Button onClick={save} disabled={saving || !dirty}>
            <Save className="mr-1 h-4 w-4" /> {saving ? 'Guardando…' : 'Guardar cambios'}
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 w-full" />)}
        </div>
      ) : (
        <div className="space-y-4">
          {tiers.map((tier, index) => (
            <Card key={tier.key + index}>
              <CardHeader className="flex flex-row items-start justify-between gap-3">
                <div>
                  <CardTitle className="text-[17px]">{tier.label || tier.key}</CardTitle>
                  <CardDescription>
                    Clave: <code>{tier.key}</code>{tier.isDefault ? ' · nivel predeterminado' : ''}
                  </CardDescription>
                </div>
                <button
                  type="button"
                  onClick={() => removeTier(index)}
                  className="rounded-md p-2 text-danger-400 hover:bg-danger-500/10"
                  title="Quitar nivel"
                  disabled={tier.isDefault}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </CardHeader>
              <CardContent>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="space-y-1.5">
                    <Label>Nombre</Label>
                    <Input
                      value={tier.label}
                      onChange={(e) => update(index, { label: e.target.value })}
                      placeholder="Plata"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Compras mínimas</Label>
                    <Input
                      type="number"
                      min={0}
                      value={tier.minPurchases ?? ''}
                      onChange={(e) => update(index, { minPurchases: e.target.value === '' ? null : Number(e.target.value) })}
                      placeholder="vacío = sin umbral"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Gasto mínimo ($)</Label>
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      value={tier.minSpent ?? ''}
                      onChange={(e) => update(index, { minSpent: e.target.value === '' ? null : Number(e.target.value) })}
                      placeholder="opcional"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Descuento (%)</Label>
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      step="0.01"
                      value={tier.discountPercent}
                      onChange={(e) => update(index, { discountPercent: Number(e.target.value) })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Tope de margen (%)</Label>
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      step="0.01"
                      value={tier.marginFloorPct}
                      onChange={(e) => update(index, { marginFloorPct: Number(e.target.value) })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Orden</Label>
                    <Input
                      type="number"
                      min={0}
                      value={tier.sortOrder}
                      onChange={(e) => update(index, { sortOrder: Number(e.target.value) })}
                    />
                  </div>
                  <div className="flex items-end gap-4 sm:col-span-2">
                    <label className="flex items-center gap-2 text-[15px] text-fg">
                      <input
                        type="checkbox"
                        className="h-4 w-4"
                        checked={tier.active}
                        onChange={(e) => update(index, { active: e.target.checked })}
                      />
                      Activo
                    </label>
                    <label className="flex items-center gap-2 text-[15px] text-fg">
                      <input
                        type="checkbox"
                        className="h-4 w-4"
                        checked={tier.isDefault}
                        onChange={(e) => {
                          if (!e.target.checked) return;
                          setTiers((prev) => prev.map((t, i) => ({ ...t, isDefault: i === index })));
                          setDirty(true);
                        }}
                      />
                      Predeterminado
                    </label>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <p className="text-[13px] text-fg-muted">
        El descuento por unidad es el menor entre <code>margen × descuento%</code> y <code>margen × tope%</code>:
        nunca deja el precio por debajo del costo. Los niveles se aplican solo a productos marcados con descuento por fidelización.
      </p>
    </div>
  );
}
