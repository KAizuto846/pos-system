'use client';

// Sección "Ventanas visibles para el cajero": el ADMIN decide qué enlaces
// puede abrir el rol CASHIER (y el HELPER dentro de sus reglas duras).

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { WINDOWS, DEFAULT_CASHIER_WINDOWS } from '@/lib/window-access';
import { invalidateWindowAccess } from '@/hooks/useWindowAccess';

export function CashierWindowsSection() {
  const [selected, setSelected] = useState<Set<string>>(new Set(DEFAULT_CASHIER_WINDOWS));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/window-access', { cache: 'no-store' });
      const d = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(d.allowed)) setSelected(new Set(d.allowed as string[]));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const toggle = (href: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(href)) next.delete(href);
      else next.add(href);
      return next;
    });
  };

 // Presets: la sugerencia reproduce el comportamiento de fábrica; "Todas"
 // marca todas las ventanas que el cajero puede tener (nunca las de admin).
 const applySuggested = () => setSelected(new Set(DEFAULT_CASHIER_WINDOWS));
 const applyAll = () => setSelected(new Set(WINDOWS.filter((w) => !w.neverCashier).map((w) => w.href)));
 const applyNone = () => setSelected(new Set());


  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/window-access', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ allowed: Array.from(selected) }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'No se pudo guardar');
      toast.success('Ventanas del cajero guardadas');
      invalidateWindowAccess();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <p className="text-body text-fg-muted">Cargando…</p>;

  return (
    <div className="space-y-4">
      <p className="text-small text-fg-muted">
        Marca las ventanas que puede ver el cajero. El administrador siempre ve todo; el ayudante
        conserva sus restricciones (sin inventario, pedidos ni proveedores). Cuenta y Configuración
        siempre están disponibles.
      </p>
 <div className="flex flex-wrap items-center gap-1.5">
 <span className="text-caption text-fg-subtle">Atajos:</span>
 <Button type="button" variant="outline" size="sm" className="h-7 text-caption" onClick={applySuggested}>
 Sugerida
 </Button>
 <Button type="button" variant="outline" size="sm" className="h-7 text-caption" onClick={applyAll}>
 Todas las permitidas
 </Button>
 <Button type="button" variant="outline" size="sm" className="h-7 text-caption" onClick={applyNone}>
 Ninguna
 </Button>
 </div>
 <p className="text-caption text-fg-subtle">
 Sugerencia de fábrica: {WINDOWS.filter((w) => DEFAULT_CASHIER_WINDOWS.includes(w.href)).map((w) => w.label).join(', ')}.
 </p>
      <div className="grid gap-2 sm:grid-cols-2">
        {WINDOWS.map((w) => {
          const disabled = Boolean(w.neverCashier);
          return (
            <label
              key={w.href}
              className={`flex items-center gap-2 rounded-md border border-line px-3 py-2 text-body ${disabled ? 'opacity-50' : 'cursor-pointer hover:bg-surface-2'}`}
            >
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={disabled ? false : selected.has(w.href)}
                disabled={disabled}
                onChange={() => toggle(w.href)}
              />
              <span className="flex-1 text-fg">{w.label}</span>
              <code className="text-caption text-fg-subtle">{w.href}</code>
              {disabled && <span className="text-caption text-fg-subtle">solo admin</span>}
            </label>
          );
        })}
      </div>
      <Button onClick={() => void save()} disabled={saving} className="gap-2">
        <Save className="h-4 w-4" /> {saving ? 'Guardando…' : 'Guardar ventanas'}
      </Button>
    </div>
  );
}
