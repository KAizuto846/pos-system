'use client';

// Diálogo de subida masiva de precio público del inventario.
// - Objetivos: criterios combinables (AND, incluido el MARGEN de ganancia) +
//   selección manual (por tabla o por el buscador del diálogo), unidos (OR).
// - Nuevo precio: fórmula sobre x = costo (x+5, x+35%, x/0.70...) con teclado
//   y botones, redondeo opcional al entero mayor (10.2 -> 11).
// - La vista previa y la aplicación las calcula el servidor con el mismo
//   módulo puro (src/lib/price-update.ts); si algo cambia entre ambas se
//   rechaza con 409 (checksum).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Search, TrendingUp, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { PillButton } from '@/components/ui/pill-tabs';
import { evaluatePriceFormula, PriceFormulaError } from '@/lib/price-update';
import { downloadFromUrl } from '@/lib/download';

export interface PriceSelectedProduct {
  id: number;
  name: string;
  barcode: string;
  price: number;
  cost: number;
}

interface PreviewChange {
  id: number;
  name: string;
  barcode: string;
  cost: number;
  oldPrice: number;
  newPrice: number;
  marginBefore: number | null;
  marginAfter: number | null;
  delta: number;
  deltaPct: number | null;
  belowCost: boolean;
  bigJump: boolean;
}

interface PricePreview {
  dryRun: true;
  formulaValid: boolean;
  formulaError: string | null;
  criteriaErrors: string[];
  criteriaActive: boolean;
  counts: {
    byCriteria: number;
    bySelection: number;
    targets: number;
    omittedNoCost: number;
    changed: number;
    unchanged: number;
    errors: number;
    belowCost: number;
    bigJump: number;
  };
  targetSample: PriceSelectedProduct[];
  sample: PreviewChange[];
  errors: Array<{ id: number; name: string; message: string }>;
  belowCostSample: PreviewChange[];
  stats: { avgDeltaPct: number | null; totalBefore: number; totalAfter: number };
  checksum: string;
  canApply: boolean;
  blockReasons: string[];
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedItems: PriceSelectedProduct[];
  departments: Array<{ id: number; name: string }>;
  suppliers: Array<{ id: number; name: string }>;
  onApplied: (updated: number) => void;
}

const LAST_FORMULA_KEY = 'pos.priceUpdate.last';
const money = (n: number) => `$${n.toFixed(2)}`;
const pct = (n: number | null) => (n === null ? '—' : `${n.toFixed(1)}%`);

const PRESETS: Array<{ label: string; formula: string }> = [
  { label: '+ $5', formula: 'x+5' },
  { label: '+ 35 %', formula: 'x+35%' },
  { label: '÷ 0.70', formula: 'x/0.70' },
  { label: '× 1.35', formula: 'x*1.35' },
  { label: '+ 20 %', formula: 'x+20%' },
  { label: '× 1.10', formula: 'x*1.10' },
];

const KEYPAD_FN = ['x', '(', ')', '%', 'C'];
const KEYPAD_DIGITS = ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', '0', '.', '+', '⌫'];

export function PriceUpdateDialog({
  open,
  onOpenChange,
  selectedItems,
  departments,
  suppliers,
  onApplied,
}: Props) {
  // --- Criterios (todos se combinan con AND) ---
  const [q, setQ] = useState('');
  const [departmentId, setDepartmentId] = useState('all');
  const [supplierId, setSupplierId] = useState('all');
  const [active, setActive] = useState('true');
  const [priceMin, setPriceMin] = useState('');
  const [priceMax, setPriceMax] = useState('');
  const [costMin, setCostMin] = useState('');
  const [costMax, setCostMax] = useState('');
  const [stockMin, setStockMin] = useState('');
  const [stockMax, setStockMax] = useState('');
  const [marginMin, setMarginMin] = useState('');
  const [marginMax, setMarginMax] = useState('');
  const [skipNoCost, setSkipNoCost] = useState(true);

  // --- Selección manual ---
  const [manualIds, setManualIds] = useState<Set<number>>(new Set());
  const [manualMeta, setManualMeta] = useState<Record<number, PriceSelectedProduct>>({});
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerResults, setPickerResults] = useState<PriceSelectedProduct[]>([]);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [pickerError, setPickerError] = useState<string | null>(null);

  // --- Fórmula ---
  const [formula, setFormula] = useState('x+35%');
  const [roundCeil, setRoundCeil] = useState(false);
  const formulaRef = useRef<HTMLInputElement>(null);

  // --- Vista previa / aplicación ---
  const [preview, setPreview] = useState<PricePreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [allowBelowCost, setAllowBelowCost] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  // Recordar la última fórmula/redondeo usados (localStorage del equipo).
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(LAST_FORMULA_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as { formula?: unknown; roundCeil?: unknown; skipNoCost?: unknown };
      if (typeof saved.formula === 'string' && saved.formula.trim()) setFormula(saved.formula);
      if (typeof saved.roundCeil === 'boolean') setRoundCeil(saved.roundCeil);
      if (typeof saved.skipNoCost === 'boolean') setSkipNoCost(saved.skipNoCost);
    } catch {
      // preferencia corrupta o sin almacenamiento: quedan los valores por defecto
    }
  }, []);

  // Al abrir: la selección de la tabla entra como selección manual.
  useEffect(() => {
    if (!open) return;
    if (selectedItems.length === 0) return;
    setManualIds((prev) => {
      const next = new Set(prev);
      selectedItems.forEach((p) => next.add(p.id));
      return next;
    });
    setManualMeta((prev) => {
      const next = { ...prev };
      selectedItems.forEach((p) => {
        next[p.id] = p;
      });
      return next;
    });
  }, [open, selectedItems]);

  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (!next) {
        setManualIds(new Set());
        setManualMeta({});
        setPickerQuery('');
        setPickerResults([]);
        setPickerError(null);
        setPreviewError(null);
        setApplyError(null);
        setConfirmOpen(false);
        setAllowBelowCost(false);
      }
      onOpenChange(next);
    },
    [onOpenChange]
  );

  // Buscador del selector manual (solo mientras el diálogo está abierto).
  useEffect(() => {
    if (!open) return;
    const term = pickerQuery.trim();
    if (term.length < 2) {
      setPickerResults([]);
      setPickerError(null);
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setPickerLoading(true);
      setPickerError(null);
      try {
        const res = await fetch(
          `/api/products?view=pick&limit=15&active=all&q=${encodeURIComponent(term)}`,
          { signal: ctrl.signal }
        );
        if (!res.ok) throw new Error('fetch');
        const data = await res.json();
        const rows: PriceSelectedProduct[] = Array.isArray(data.products)
          ? data.products.map((p: { id: number; name: string; barcode: string; price: number; cost: number }) => ({
              id: p.id,
              name: p.name,
              barcode: p.barcode,
              price: p.price,
              cost: p.cost,
            }))
          : [];
        setPickerResults(rows);
        setManualMeta((prev) => {
          const next = { ...prev };
          rows.forEach((p) => {
            next[p.id] = p;
          });
          return next;
        });
      } catch (e) {
        if (!(e instanceof DOMException && e.name === 'AbortError')) {
          setPickerError('No se pudo buscar productos');
        }
      } finally {
        setPickerLoading(false);
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [open, pickerQuery]);

  const toggleManual = useCallback(
    (p: PriceSelectedProduct) => {
      setManualIds((prev) => {
        const next = new Set(prev);
        if (next.has(p.id)) next.delete(p.id);
        else next.add(p.id);
        return next;
      });
      setManualMeta((prev) => ({ ...prev, [p.id]: p }));
    },
    []
  );

  const removeManual = useCallback((id: number) => {
    setManualIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);

  const manualList = useMemo(
    () =>
      Array.from(manualIds)
        .map((id) => manualMeta[id])
        .filter((p): p is PriceSelectedProduct => Boolean(p))
        .sort((a, b) => a.name.localeCompare(b.name, 'es')),
    [manualIds, manualMeta]
  );

  // Prueba rápida local con costo $10 usando el mismo evaluador del servidor.
  const formulaSample = useMemo(() => {
    try {
      const value = evaluatePriceFormula(formula, 10, { roundCeil });
      return { ok: true as const, value };
    } catch (e) {
      return { ok: false as const, error: e instanceof PriceFormulaError ? e.message : 'Fórmula no válida' };
    }
  }, [formula, roundCeil]);

  const criteria = useMemo(
    () => ({
      q: q.trim() || undefined,
      departmentId: departmentId === 'all' ? undefined : departmentId,
      supplierId: supplierId === 'all' ? undefined : supplierId,
      active,
      priceMin,
      priceMax,
      costMin,
      costMax,
      stockMin,
      stockMax,
      marginMin,
      marginMax,
    }),
    [q, departmentId, supplierId, active, priceMin, priceMax, costMin, costMax, stockMin, stockMax, marginMin, marginMax]
  );

  const requestBody = useMemo(
    () => ({
      formula,
      roundCeil,
      criteria,
      ids: Array.from(manualIds),
      skipNoCost,
      allowBelowCost,
      dryRun: true,
    }),
    [formula, roundCeil, criteria, manualIds, skipNoCost, allowBelowCost]
  );

  // Vista previa (con debounce). El servidor recalcula todo con el mismo plan.
  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setPreviewLoading(true);
      try {
        const res = await fetch('/api/products/price-update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestBody),
          signal: ctrl.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setPreviewError(typeof data.error === 'string' ? data.error : 'No se pudo calcular la vista previa');
          setPreview(null);
          return;
        }
        setPreview(data as PricePreview);
        setPreviewError(null);
      } catch (e) {
        if (!(e instanceof DOMException && e.name === 'AbortError')) {
          setPreviewError('No se pudo conectar con el servidor');
        }
      } finally {
        setPreviewLoading(false);
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [open, requestBody, refreshTick]);

  // La vista previa quedó vieja: si el usuario tocó la fórmula, quitar "bajo costo".
  useEffect(() => {
    setApplyError(null);
  }, [requestBody]);

  const insertToken = useCallback(
    (token: string) => {
      const el = formulaRef.current;
      const start = el?.selectionStart ?? formula.length;
      const end = el?.selectionEnd ?? formula.length;
      let next: string;
      let cursor: number;
      if (token === 'C') {
        next = '';
        cursor = 0;
      } else if (token === '⌫') {
        if (start !== end) {
          next = formula.slice(0, start) + formula.slice(end);
          cursor = start;
        } else if (start > 0) {
          next = formula.slice(0, start - 1) + formula.slice(start);
          cursor = start - 1;
        } else {
          next = formula;
          cursor = 0;
        }
      } else {
        if (formula.length + token.length > 60) return;
        next = formula.slice(0, start) + token + formula.slice(end);
        cursor = start + token.length;
      }
      setFormula(next);
      requestAnimationFrame(() => {
        el?.focus();
        try {
          el?.setSelectionRange(cursor, cursor);
        } catch {
          // sin selección disponible
        }
      });
    },
    [formula]
  );

  const canApply = Boolean(preview?.canApply) && !previewLoading && !applying;
  const belowCostCount = preview?.counts.belowCost ?? 0;

  const handleApply = useCallback(async () => {
    if (!preview || applying) return;
    setApplying(true);
    setApplyError(null);
    try {
      const res = await fetch('/api/products/price-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...requestBody,
          dryRun: false,
          allowBelowCost,
          expected: { count: preview.counts.targets, checksum: preview.checksum },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = typeof data.error === 'string' ? data.error : 'No se pudo aplicar la subida de precios';
        setApplyError(msg);
        toast.error(msg);
        setConfirmOpen(false);
        if (res.status === 409) setRefreshTick((t) => t + 1);
        return;
      }
      try {
        window.localStorage.setItem(
          LAST_FORMULA_KEY,
          JSON.stringify({ formula: formula.trim(), roundCeil, skipNoCost })
        );
      } catch {
        // sin almacenamiento: no es crítico
      }
      const newBatchId = Number(data.batchId);
      toast.success(
        (t) => (
          <span className="flex flex-col gap-1">
            <span>Precio público actualizado en {data.updated} producto(s).</span>
            {Number.isInteger(newBatchId) && newBatchId > 0 && (
              <button
                type="button"
                className="self-start cursor-pointer text-caption font-semibold underline underline-offset-2"
                onClick={() => {
                  toast.dismiss(t.id);
                  void downloadFromUrl(
                    `/api/products/price-update/history/${newBatchId}/export`,
                    `cambio-precios-lote-${newBatchId}.csv`
                  ).catch(() => toast.error('No se pudo descargar la lista de cambios'));
                }}
              >
                Descargar lista de cambios (CSV)
              </button>
            )}
          </span>
        ),
        { duration: 10000 }
      );
      setConfirmOpen(false);
      onApplied(Number(data.updated) || 0);
      handleOpenChange(false);
    } catch {
      setApplyError('No se pudo conectar con el servidor');
    } finally {
      setApplying(false);
    }
  }, [preview, applying, requestBody, allowBelowCost, formula, roundCeil, skipNoCost, onApplied, handleOpenChange]);

  const selectedCount = preview?.counts.targets ?? manualList.length;

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent resizable storageKey="price-update" className="max-h-[95vh] w-[min(96vw,1360px)] overflow-y-auto p-5 sm:p-6">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <TrendingUp className="h-5 w-5 text-brand" aria-hidden />
              Subida masiva de precio público
            </DialogTitle>
            <DialogDescription>
              Elige los productos por criterios combinables, a mano o ambos, y define el nuevo precio con
              una fórmula sobre <span className="font-mono">x</span> = precio de compra.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {/* 1 · Criterios combinables */}
            <section className="rounded-2xl border border-line bg-surface-2 p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-small font-semibold text-fg">1 · Por criterios</h3>
                <span className="text-caption text-fg-subtle">Todas las condiciones se cumplen a la vez</span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="pu-q" className="text-caption text-fg-subtle">Buscar por nombre o código</Label>
                  <Input
                    id="pu-q"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="Ej. paracetamol, 750…"
                    autoComplete="off"
                    className="h-9 rounded-lg border-line bg-surface"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pu-depto" className="text-caption text-fg-subtle">Departamento</Label>
                  <Select value={departmentId} onValueChange={setDepartmentId}>
                    <SelectTrigger id="pu-depto" className="h-9 rounded-lg border-line bg-surface">
                      <SelectValue placeholder="Departamento" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Todos los departamentos</SelectItem>
                      {departments.map((d) => (
                        <SelectItem key={d.id} value={String(d.id)}>{d.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pu-prov" className="text-caption text-fg-subtle">Proveedor</Label>
                  <Select value={supplierId} onValueChange={setSupplierId}>
                    <SelectTrigger id="pu-prov" className="h-9 rounded-lg border-line bg-surface">
                      <SelectValue placeholder="Proveedor" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Todos los proveedores</SelectItem>
                      <SelectItem value="none">Sin proveedor</SelectItem>
                      {suppliers.map((s) => (
                        <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pu-estado" className="text-caption text-fg-subtle">Estado</Label>
                  <Select value={active} onValueChange={setActive}>
                    <SelectTrigger id="pu-estado" className="h-9 rounded-lg border-line bg-surface">
                      <SelectValue placeholder="Estado" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="true">Solo activos</SelectItem>
                      <SelectItem value="false">Solo inactivos</SelectItem>
                      <SelectItem value="all">Activos e inactivos</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {(
                  [
                    ['pu-price-min', 'Precio mín', priceMin, setPriceMin, '0.01'],
                    ['pu-price-max', 'Precio máx', priceMax, setPriceMax, '0.01'],
                    ['pu-cost-min', 'Costo mín', costMin, setCostMin, '0.01'],
                    ['pu-cost-max', 'Costo máx', costMax, setCostMax, '0.01'],
                    ['pu-stock-min', 'Stock mín', stockMin, setStockMin, '1'],
                    ['pu-stock-max', 'Stock máx', stockMax, setStockMax, '1'],
                  ] as Array<[string, string, string, (v: string) => void, string]>
                ).map(([id, label, value, setter, step]) => (
                  <div key={id} className="space-y-1.5">
                    <Label htmlFor={id} className="text-caption text-fg-subtle">{label}</Label>
                    <Input
                      id={id}
                      type="number"
                      inputMode="decimal"
                      step={step}
                      min="0"
                      placeholder="—"
                      value={value}
                      onChange={(e) => setter(e.target.value)}
                      className="h-9 rounded-lg border-line bg-surface font-mono tabular-nums"
                    />
                  </div>
                ))}
              </div>

              {/* Margen de ganancia: criterio de primera clase */}
              <div className="mt-3 rounded-xl border border-brand/40 bg-brand/5 p-3">
                <div className="flex flex-wrap items-end gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="pu-margin-min" className="text-caption font-semibold text-fg">Margen mín %</Label>
                    <Input
                      id="pu-margin-min"
                      type="number"
                      inputMode="decimal"
                      step="0.1"
                      placeholder="0"
                      value={marginMin}
                      onChange={(e) => setMarginMin(e.target.value)}
                      className="h-9 w-28 rounded-lg border-line bg-surface font-mono tabular-nums"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="pu-margin-max" className="text-caption font-semibold text-fg">Margen máx %</Label>
                    <Input
                      id="pu-margin-max"
                      type="number"
                      inputMode="decimal"
                      step="0.1"
                      placeholder="100"
                      value={marginMax}
                      onChange={(e) => setMarginMax(e.target.value)}
                      className="h-9 w-28 rounded-lg border-line bg-surface font-mono tabular-nums"
                    />
                  </div>
                  <p className="max-w-xs text-caption text-fg-subtle">
                    Margen de ganancia = (precio − costo) ÷ precio. Ej.: costo $60 y precio $80 → 25 %.
                  </p>
                  <label className="flex cursor-pointer items-center gap-2 sm:ml-auto">
                    <Checkbox
                      checked={skipNoCost}
                      onCheckedChange={(v) => setSkipNoCost(v === true)}
                      aria-label="Omitir productos con costo menor o igual a cero"
                    />
                    <span className="text-small text-fg">Omitir sin costo (costo ≤ 0)</span>
                  </label>
                </div>
              </div>
            </section>

            {/* 2 · Selección manual */}
            <section className="rounded-2xl border border-line bg-surface-2 p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-small font-semibold text-fg">2 · Selección manual</h3>
                <span className="text-caption text-fg-subtle">
                  Se suma a los criterios (unión) · {manualList.length} a mano
                </span>
              </div>

              {manualList.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {manualList.slice(0, 14).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => removeManual(p.id)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1 text-caption text-fg-muted transition-colors hover:border-line-strong hover:text-fg"
                      title={`Quitar ${p.name} de la selección manual`}
                      aria-label={`Quitar ${p.name} de la selección manual`}
                    >
                      <span className="max-w-[12rem] truncate">{p.name}</span>
                      <span className="font-mono text-fg-subtle">{money(p.cost)}</span>
                      <X className="h-3 w-3" aria-hidden />
                    </button>
                  ))}
                  {manualList.length > 14 && (
                    <span className="self-center text-caption text-fg-subtle">+{manualList.length - 14} más</span>
                  )}
                </div>
              ) : (
                <p className="text-small text-fg-subtle">
                  Ninguno elegido a mano. Marca productos en la tabla antes de abrir este diálogo o búscalos aquí.
                </p>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <div className="relative min-w-[14rem] flex-1">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle"
                    aria-hidden
                  />
                  <Input
                    id="pu-picker"
                    value={pickerQuery}
                    onChange={(e) => setPickerQuery(e.target.value)}
                    placeholder="Buscar producto para marcar a mano (nombre o código)…"
                    autoComplete="off"
                    className="h-9 rounded-lg border-line bg-surface pl-8"
                  />
                </div>
                {manualList.length > 0 && (
                  <PillButton
                    onClick={() => {
                      setManualIds(new Set());
                    }}
                  >
                    Quitar selección manual
                  </PillButton>
                )}
              </div>
              {pickerError && (
                <p className="mt-2 text-caption text-danger-700 dark:text-danger-700" role="alert">{pickerError}</p>
              )}
              {pickerLoading && <p className="mt-2 text-caption text-fg-subtle">Buscando…</p>}
              {pickerResults.length > 0 && (
                <ul className="mt-2 max-h-48 divide-y divide-line overflow-y-auto rounded-xl border border-line bg-surface">
                  {pickerResults.map((p) => (
                    <li key={p.id}>
                      <label className="flex cursor-pointer items-center gap-2.5 px-3 py-2 hover:bg-surface-2">
                        <Checkbox
                          checked={manualIds.has(p.id)}
                          onCheckedChange={() => toggleManual(p)}
                          aria-label={`Marcar ${p.name}`}
                        />
                        <span className="min-w-0 flex-1 truncate text-small text-fg">{p.name}</span>
                        <span className="hidden font-mono text-caption text-fg-subtle sm:inline">{p.barcode || '—'}</span>
                        <span className="font-mono text-caption text-fg-muted">costo {money(p.cost)}</span>
                        <span className="font-mono text-caption text-fg-muted">precio {money(p.price)}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* 3 · Fórmula del nuevo precio */}
            <section className="rounded-2xl border border-line bg-surface-2 p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-small font-semibold text-fg">3 · Nuevo precio público</h3>
                <span className="text-caption text-fg-subtle">
                  <span className="font-mono">x</span> = precio de compra (costo)
                </span>
              </div>

              <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="pu-formula" className="text-caption text-fg-subtle">Fórmula</Label>
                    <Input
                      id="pu-formula"
                      ref={formulaRef}
                      value={formula}
                      onChange={(e) => setFormula(e.target.value)}
                      placeholder="x+35%"
                      spellCheck={false}
                      autoComplete="off"
                      aria-invalid={!formulaSample.ok}
                      aria-describedby="pu-formula-help"
                      className="h-11 rounded-xl border-line bg-surface font-mono text-base tabular-nums"
                    />
                  </div>
                  <p id="pu-formula-help" className="text-caption text-fg-subtle">
                    Acepta <span className="font-mono">x</span>, números, <span className="font-mono">+ − * / ( )</span> y{' '}
                    <span className="font-mono">%</span> (= porcentaje del costo). Sin redondeo se guardan 2 decimales.
                  </p>
                  {formulaSample.ok ? (
                    <p className="text-small text-fg-muted">
                      Prueba con costo $10.00 →{' '}
                      <span className="font-mono font-semibold text-fg">{money(formulaSample.value)}</span>
                      {roundCeil ? ' (redondeado al entero mayor)' : ''}
                    </p>
                  ) : (
                    <p className="flex items-start gap-1.5 text-small text-danger-700 dark:text-danger-700" role="alert">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                      {formulaSample.error}
                    </p>
                  )}

                  <div className="flex flex-wrap gap-1.5" aria-label="Fórmulas de ejemplo">
                    {PRESETS.map((preset) => (
                      <PillButton
                        key={preset.formula}
                        onClick={() => setFormula(preset.formula)}
                        active={formula.trim() === preset.formula}
                        className="px-3 py-1 font-mono text-caption"
                      >
                        {preset.label}
                      </PillButton>
                    ))}
                  </div>

                  <label className="flex cursor-pointer items-start gap-2 pt-1">
                    <Checkbox
                      checked={roundCeil}
                      onCheckedChange={(v) => setRoundCeil(v === true)}
                      aria-label="Redondear al entero mayor"
                    />
                    <span className="text-small text-fg">
                      Redondear al entero mayor{' '}
                      <span className="text-fg-subtle">(10.2 → 11; 10.0 → 10)</span>
                    </span>
                  </label>
                </div>

                {/* Teclado */}
                <div className="space-y-1.5" role="group" aria-label="Teclado de la fórmula">
                  <div className="grid grid-cols-5 gap-1.5">
                    {KEYPAD_FN.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => insertToken(t)}
                        className="h-9 cursor-pointer rounded-lg border border-line bg-surface font-mono text-small font-semibold text-fg transition-colors hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
                        aria-label={t === 'C' ? 'Limpiar fórmula' : t === 'x' ? 'Insertar x' : `Insertar ${t}`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {KEYPAD_DIGITS.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => insertToken(t)}
                        className="h-9 cursor-pointer rounded-lg border border-line bg-surface font-mono text-small text-fg transition-colors hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
                        aria-label={
                          t === '⌫'
                            ? 'Borrar último carácter'
                            : t === '×'
                              ? 'Multiplicar'
                              : t === '÷'
                                ? 'Dividir'
                                : t === '−'
                                  ? 'Restar'
                                  : `Insertar ${t}`
                        }
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                  <p className="text-caption text-fg-subtle">También puedes escribir con el teclado.</p>
                </div>
              </div>
            </section>

            {/* 4 · Vista previa */}
            <section className="rounded-2xl border border-line bg-surface-2 p-4" aria-live="polite">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-small font-semibold text-fg">4 · Vista previa (sin guardar)</h3>
                <span className="text-caption text-fg-subtle">
                  {previewLoading ? 'Calculando…' : 'Calculada con los precios actuales de la base de datos'}
                </span>
              </div>

              {previewError && (
                <div
                  role="alert"
                  className="rounded-xl border border-danger-500/40 bg-danger-500/10 p-3 text-small text-danger-700 dark:text-danger-700"
                >
                  {previewError}
                </div>
              )}

              {!previewError && preview && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                    <div className="rounded-xl border border-line bg-surface p-3">
                      <p className="text-caption text-fg-subtle">Productos objetivo</p>
                      <p className="font-mono text-h3 font-semibold tabular-nums text-fg">{preview.counts.targets}</p>
                      <p className="text-caption text-fg-subtle">
                        criterios {preview.counts.byCriteria} · a mano {preview.counts.bySelection}
                        {preview.counts.omittedNoCost > 0 ? ` · omitidos sin costo ${preview.counts.omittedNoCost}` : ''}
                      </p>
                    </div>
                    <div className="rounded-xl border border-line bg-surface p-3">
                      <p className="text-caption text-fg-subtle">Cambian de precio</p>
                      <p className="font-mono text-h3 font-semibold tabular-nums text-fg">{preview.counts.changed}</p>
                      <p className="text-caption text-fg-subtle">
                        sin cambio {preview.counts.unchanged}
                        {preview.counts.bigJump > 0 ? ` · saltos >3× ${preview.counts.bigJump}` : ''}
                      </p>
                    </div>
                    <div className="rounded-xl border border-line bg-surface p-3">
                      <p className="text-caption text-fg-subtle">Cambio promedio</p>
                      <p className="font-mono text-h3 font-semibold tabular-nums text-fg">
                        {preview.stats.avgDeltaPct === null
                          ? '—'
                          : `${preview.stats.avgDeltaPct > 0 ? '+' : ''}${preview.stats.avgDeltaPct.toFixed(1)}%`}
                      </p>
                      <p className="text-caption text-fg-subtle">dif. media de precio público</p>
                    </div>
                    <div className="rounded-xl border border-line bg-surface p-3">
                      <p className="text-caption text-fg-subtle">Suma de precios</p>
                      <p className="font-mono text-h3 font-semibold tabular-nums text-fg">
                        {money(preview.stats.totalAfter)}
                      </p>
                      <p className="text-caption text-fg-subtle">antes {money(preview.stats.totalBefore)}</p>
                    </div>
                  </div>

                  {preview.blockReasons.length > 0 && (
                    <div
                      role="alert"
                      className="rounded-xl border border-warn-500/40 bg-warn-500/10 p-3"
                    >
                      <p className="flex items-center gap-1.5 text-small font-semibold text-warn-700 dark:text-warn-700">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        Todavía no se puede aplicar
                      </p>
                      <ul className="mt-1 list-disc pl-5 text-small text-warn-700 dark:text-warn-700">
                        {preview.blockReasons.map((reason, i) => (
                          <li key={i}>{reason}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {preview.errors.length > 0 && (
                    <div className="rounded-xl border border-danger-500/40 bg-danger-500/10 p-3">
                      <p className="flex items-center gap-1.5 text-small font-semibold text-danger-700 dark:text-danger-700">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        {preview.counts.errors} producto(s) no se pueden calcular con esta fórmula
                      </p>
                      <ul className="mt-1 max-h-32 list-disc overflow-y-auto pl-5 text-caption text-danger-700 dark:text-danger-700">
                        {preview.errors.map((err) => (
                          <li key={err.id}>
                            <span className="font-medium">{err.name}:</span> {err.message}
                          </li>
                        ))}
                      </ul>
                      {preview.counts.errors > preview.errors.length && (
                        <p className="mt-1 text-caption text-danger-700 dark:text-danger-700">
                          … y {preview.counts.errors - preview.errors.length} más
                        </p>
                      )}
                    </div>
                  )}

                  {preview.counts.belowCost > 0 && (
                    <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-danger-500/40 bg-danger-500/10 p-3">
                      <Checkbox
                        checked={allowBelowCost}
                        onCheckedChange={(v) => setAllowBelowCost(v === true)}
                        aria-label="Aplicar aunque queden productos por debajo de su costo"
                      />
                      <span className="text-small text-fg">
                        Aplicar aunque {preview.counts.belowCost} producto(s) queden por debajo de su costo
                        <span className="block text-caption text-fg-subtle">
                          {preview.belowCostSample
                            .slice(0, 3)
                            .map((c) => `${c.name}: ${money(c.newPrice)} < costo ${money(c.cost)}`)
                            .join(' · ')}
                          {preview.counts.belowCost > 3 ? ' …' : ''}
                        </span>
                      </span>
                    </label>
                  )}

                  {preview.sample.length > 0 && (
                    <div className="overflow-hidden rounded-xl border border-line bg-surface">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-small">
                          <thead className="bg-surface-2 text-caption text-fg-subtle">
                            <tr>
                              <th className="px-3 py-2 font-medium">Producto</th>
                              <th className="px-3 py-2 text-right font-medium">Costo</th>
                              <th className="px-3 py-2 text-right font-medium">Precio actual</th>
                              <th className="px-3 py-2 text-right font-medium">Precio nuevo</th>
                              <th className="px-3 py-2 text-right font-medium">Margen</th>
                              <th className="px-3 py-2 text-right font-medium">Cambio</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-line">
                            {preview.sample.slice(0, 60).map((c) => (
                              <tr key={c.id}>
                                <td className="max-w-[16rem] px-3 py-1.5">
                                  <p className="truncate text-fg" title={c.name}>{c.name}</p>
                                  {c.belowCost && (
                                    <span className="text-caption text-danger-700 dark:text-danger-700">
                                      Queda bajo el costo
                                    </span>
                                  )}
                                  {c.bigJump && (
                                    <span className="ml-1 text-caption text-warn-700 dark:text-warn-700">
                                      Salto grande
                                    </span>
                                  )}
                                </td>
                                <td className="px-3 py-1.5 text-right font-mono tabular-nums text-fg-muted">
                                  {money(c.cost)}
                                </td>
                                <td className="px-3 py-1.5 text-right font-mono tabular-nums text-fg-muted">
                                  {money(c.oldPrice)}
                                </td>
                                <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums text-fg">
                                  {money(c.newPrice)}
                                </td>
                                <td className="px-3 py-1.5 text-right font-mono tabular-nums text-fg-muted">
                                  {pct(c.marginBefore)} → {pct(c.marginAfter)}
                                </td>
                                <td
                                  className={
                                    'px-3 py-1.5 text-right font-mono tabular-nums ' +
                                    (c.delta > 0
                                      ? 'text-brand-strong'
                                      : c.delta < 0
                                        ? 'text-warn-700 dark:text-warn-700'
                                        : 'text-fg-subtle')
                                  }
                                >
                                  {c.delta > 0 ? '+' : ''}
                                  {money(c.delta)}
                                  {c.deltaPct !== null
                                    ? ` (${c.deltaPct > 0 ? '+' : ''}${c.deltaPct.toFixed(1)}%)`
                                    : ''}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      {preview.counts.targets > Math.min(preview.sample.length, 60) && (
                        <p className="border-t border-line px-3 py-2 text-caption text-fg-subtle">
                          Mostrando {Math.min(preview.sample.length, 60)} de {preview.counts.targets} productos afectados.
                        </p>
                      )}
                    </div>
                  )}

                  {preview.counts.targets === 0 && !previewLoading && (
                    <p className="text-small text-fg-subtle">
                      Aún no hay productos objetivo: llena algún criterio (por ejemplo el margen) o marca productos a mano.
                    </p>
                  )}
                </div>
              )}
            </section>
          </div>

          <DialogFooter className="mt-2 gap-2 sm:justify-between">
            <p className="text-caption text-fg-subtle sm:max-w-[50%]">
              {previewLoading
                ? 'Calculando vista previa…'
                : preview && canApply
                  ? `Se actualizará el precio público de ${preview.counts.changed} de ${preview.counts.targets} producto(s).`
                  : applyError
                    ? ''
                    : preview?.blockReasons[0] ?? ''}
            </p>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={applying}>
                Cancelar
              </Button>
              <Button onClick={() => setConfirmOpen(true)} disabled={!canApply} data-testid="price-apply-btn">
                <TrendingUp className="mr-2 h-4 w-4" aria-hidden />
                {previewLoading
                  ? 'Calculando…'
                  : `Aplicar a ${preview ? preview.counts.changed : 0} producto(s)`}
              </Button>
            </div>
          </DialogFooter>

          {applyError && (
            <p
              role="alert"
              className="rounded-xl border border-danger-500/40 bg-danger-500/10 p-3 text-small text-danger-700 dark:text-danger-700"
            >
              {applyError}
            </p>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={(v) => {
          if (!applying) setConfirmOpen(v);
        }}
        title="¿Aplicar la subida de precios?"
        body={
          preview
            ? `Se cambiará el precio público de ${preview.counts.changed} producto(s) con la fórmula "${formula.trim()}"${
                roundCeil ? ' (redondeo al entero mayor)' : ''
              }.`
            : ''
        }
        confirmLabel={applying ? 'Aplicando…' : 'Sí, actualizar precios'}
        cancelLabel="Revisar"
        destructive
        onConfirm={() => {
          if (!applying) void handleApply();
        }}
      />
    </>
  );
}
