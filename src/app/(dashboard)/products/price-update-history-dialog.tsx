'use client';

// Historial de la subida masiva de precio público + deshacer.
// Cada lote guarda TODOS los cambios (id, precio anterior, precio nuevo); el
// deshacer solo revierte los productos cuyo precio sigue igual al de la
// subida y reporta como conflicto los que cambiaron después.

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Download, History, Undo2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { formatDateTime } from '@/lib/utils';
import { downloadFromUrl } from '@/lib/download';

interface BatchRow {
  id: number;
  createdAt: string;
  userName: string;
  formula: string;
  roundCeil: boolean;
  criteriaCount: number;
  selectionCount: number;
  updatedCount: number;
  totalBefore: number;
  totalAfter: number;
  undoneAt: string | null;
  undoneBy: string;
}

interface UndoConflict {
  id: number;
  name: string;
  currentPrice: number;
  oldPrice: number;
  newPrice: number;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUndone: () => void;
}

const money = (n: number) => `$${n.toFixed(2)}`;

export function PriceUpdateHistoryDialog({ open, onOpenChange, onUndone }: Props) {
  const [batches, setBatches] = useState<BatchRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [undoBatch, setUndoBatch] = useState<BatchRow | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [exportingId, setExportingId] = useState(0);
  const [undoError, setUndoError] = useState<{ message: string; conflicts: UndoConflict[] } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/products/price-update/history?limit=15');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === 'string' ? data.error : 'No se pudo cargar el historial');
        setBatches([]);
        return;
      }
      setBatches(Array.isArray(data.batches) ? data.batches : []);
    } catch {
      setError('No se pudo conectar con el servidor');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const handleExport = useCallback(async (b: BatchRow) => {
    setExportingId(b.id);
    try {
      await downloadFromUrl(
        `/api/products/price-update/history/${b.id}/export`,
        `cambio-precios-lote-${b.id}.csv`
      );
    } catch {
      toast.error('No se pudo exportar la lista de cambios');
    } finally {
      setExportingId(0);
    }
  }, []);

  const doUndo = useCallback(async () => {
    if (!undoBatch || undoing) return;
    setUndoing(true);
    setUndoError(null);
    try {
      const res = await fetch(`/api/products/price-update/history/${undoBatch.id}/undo`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = typeof data.error === 'string' ? data.error : 'No se pudo deshacer la subida de precios';
        toast.error(msg);
        setUndoError({ message: msg, conflicts: Array.isArray(data.conflicts) ? data.conflicts : [] });
        setUndoBatch(null);
        return;
      }
      const extra =
        data.conflictsCount > 0
          ? ` · ${data.conflictsCount} con precio cambiado después no se tocaron`
          : '';
      toast.success(`Se revirtieron ${data.reverted} producto(s)${data.alreadyOld ? ` · ${data.alreadyOld} ya estaban como antes` : ''}${extra}`);
      setUndoBatch(null);
      await load();
      onUndone();
    } catch {
      toast.error('No se pudo conectar con el servidor');
    } finally {
      setUndoing(false);
    }
  }, [undoBatch, undoing, load, onUndone]);

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) {
            setUndoBatch(null);
            setUndoError(null);
          }
          onOpenChange(next);
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto p-5 sm:p-6">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <History className="h-5 w-5 text-brand" aria-hidden />
              Historial de subidas de precio
            </DialogTitle>
            <DialogDescription>
              Cada subida masiva queda guardada aquí. Puedes deshacerla siempre que los precios no hayan
              cambiado de nuevo después.
            </DialogDescription>
          </DialogHeader>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-danger-500/40 bg-danger-500/10 p-3 text-small text-danger-700 dark:text-danger-300"
            >
              {error}
            </div>
          )}

          {undoError && (
            <div
              role="alert"
              className="rounded-xl border border-warn-500/40 bg-warn-500/10 p-3 text-small text-warn-700 dark:text-warn-300"
            >
              <p className="flex items-start gap-1.5 font-semibold">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                {undoError.message}
              </p>
              {undoError.conflicts.length > 0 && (
                <ul className="mt-1 list-disc pl-5 text-caption">
                  {undoError.conflicts.slice(0, 8).map((c) => (
                    <li key={c.id}>
                      {c.name}: ahora {money(c.currentPrice)} (esta subida lo dejó en {money(c.newPrice)}; antes {money(c.oldPrice)})
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {loading ? (
            <p className="py-6 text-center text-small text-fg-muted">Cargando historial…</p>
          ) : batches.length === 0 && !error ? (
            <p className="py-6 text-center text-small text-fg-muted">
              Aún no hay subidas masivas de precio público.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {batches.map((b) => {
                const undone = Boolean(b.undoneAt);
                return (
                  <li
                    key={b.id}
                    className="rounded-2xl border border-line bg-surface-2 p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-small font-medium text-fg">Lote #{b.id}</span>
                        <span className="rounded-full border border-line bg-surface px-2 py-0.5 font-mono text-caption text-fg">
                          {b.formula}
                          {b.roundCeil ? ' ↑' : ''}
                        </span>
                        <span
                          className={
                            'rounded-full px-2 py-0.5 text-caption font-medium ' +
                            (undone
                              ? 'bg-warn-500/15 text-warn-700 dark:text-warn-300'
                              : 'bg-brand/15 text-brand-strong dark:text-brand')
                          }
                        >
                          {undone ? 'Deshecha' : 'Aplicada'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void handleExport(b)}
                          disabled={exportingId === b.id}
                          title="Descargar la lista de cambios (producto, precio de compra y precio nuevo) en CSV"
                          aria-label={`Exportar CSV del lote ${b.id}`}
                        >
                          <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                          {exportingId === b.id ? 'Descargando…' : 'Exportar CSV'}
                        </Button>
                        {!undone && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="border-danger-500/40 text-danger-600 hover:bg-danger-500/10 dark:text-danger-300"
                            onClick={() => setUndoBatch(b)}
                            disabled={undoing}
                          >
                            <Undo2 className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                            Deshacer
                          </Button>
                        )}
                      </div>
                    </div>
                    <p className="mt-1.5 text-small text-fg-muted">
                      {formatDateTime(b.createdAt)} · {b.userName || 'usuario'} · {b.updatedCount} producto(s)
                      {' '}· candidatos: {b.criteriaCount} por criterios
                      {b.selectionCount > 0 ? `, ${b.selectionCount} a mano` : ''}
                    </p>
                    <p className="mt-0.5 font-mono text-caption text-fg-subtle">
                      Suma de precios {money(b.totalBefore)} → {money(b.totalAfter)}
                    </p>
                    {undone && (
                      <p className="mt-1 text-caption text-warn-700 dark:text-warn-300">
                        Deshecha el {formatDateTime(b.undoneAt as string)}
                        {b.undoneBy ? ` por ${b.undoneBy}` : ''}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cerrar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(undoBatch)}
        onOpenChange={(next) => {
          if (!undoing && !next) setUndoBatch(null);
        }}
        title="¿Deshacer esta subida de precios?"
        body={
          undoBatch
            ? `Se devolverán hasta ${undoBatch.updatedCount} producto(s) a su precio anterior (fórmula "${undoBatch.formula}" del ${formatDateTime(undoBatch.createdAt)}). Los productos cuyo precio haya cambiado después no se tocan y se te informará.`
            : ''
        }
        confirmLabel={undoing ? 'Deshaciendo…' : 'Sí, deshacer subida'}
        cancelLabel="Cancelar"
        destructive
        onConfirm={() => {
          if (!undoing) void doUndo();
        }}
      />
    </>
  );
}
