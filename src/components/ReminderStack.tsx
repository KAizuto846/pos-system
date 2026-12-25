'use client';

// Recordatorios insistentes (DISENO-MEJORAS-13 §3.3): tarjetas en la esquina
// superior derecha que NO tienen X; se van solo al marcar «Hecho» (o al
// posponer). Se recargan al abrir y cada 60 s; sobreviven a recargar la página
// porque el estado vive en CalendarOccurrence, no en el navegador.

import { useCallback, useEffect, useState } from 'react';
import { Bell, Check } from 'lucide-react';

interface DueReminder {
  id: number;
  scheduledAt: string;
  event: { id: number; title: string; description: string };
}

const POLL_MS = 60_000;

export default function ReminderStack() {
  const [items, setItems] = useState<DueReminder[]>([]);
  const [busy, setBusy] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/reminders/due', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      setItems(Array.isArray(data.reminders) ? data.reminders : []);
    } catch {
      console.warn('No se pudieron cargar los recordatorios (se reintenta en el siguiente ciclo)');
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  const act = async (id: number, action: 'done' | 'move', minutes?: number) => {
    setBusy(id);
    try {
      const scheduledAt = minutes ? new Date(Date.now() + minutes * 60_000).toISOString() : undefined;
      const res = await fetch(`/api/calendar/occurrences/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, scheduledAt }),
      });
      if (res.ok) setItems((prev) => prev.filter((r) => r.id !== id));
    } finally {
      setBusy(null);
    }
  };

  if (items.length === 0) return null;

  return (
    <div className="pointer-events-none fixed right-4 top-4 z-[130] flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2">
      {items.map((r) => (
        <div
          key={r.id}
          role="alert"
          className="pointer-events-auto rounded-lg border border-warn-500/60 bg-surface p-3 shadow-xl"
        >
          <div className="flex items-start gap-2">
            <Bell className="mt-0.5 h-4 w-4 shrink-0 text-warn-700" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-body font-semibold text-fg">{r.event.title}</p>
              {r.event.description ? (
                <p className="line-clamp-2 text-small text-fg-muted">{r.event.description}</p>
              ) : null}
              <p className="mt-0.5 text-small text-fg-subtle">
                {new Date(r.scheduledAt).toLocaleString('es-MX', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}
              </p>
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled={busy === r.id}
              onClick={() => void act(r.id, 'done')}
              className="inline-flex items-center gap-1 rounded-md bg-ok-700 px-2.5 py-1.5 text-small font-medium text-canvas hover:bg-ok-600 disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" /> Hecho
            </button>
            <button
              type="button"
              disabled={busy === r.id}
              onClick={() => void act(r.id, 'move', 10)}
              className="rounded-md border border-line px-2.5 py-1.5 text-small text-fg-muted hover:bg-surface-2 disabled:opacity-50"
            >
              Posponer 10 min
            </button>
            <button
              type="button"
              disabled={busy === r.id}
              onClick={() => void act(r.id, 'move', 60)}
              className="rounded-md border border-line px-2.5 py-1.5 text-small text-fg-muted hover:bg-surface-2 disabled:opacity-50"
            >
              1 h
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
