'use client';

// Widget "Calendario y tareas" del dashboard: lo que está agendado en el
// Calendario (tareas y recordatorios, incluidas las recurrencias ya
// materializadas) para hoy y los próximos 7 días, más lo atrasado pendiente.
// Lista plana con divisores (sin cajas dentro de la tarjeta).

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { CalendarDays, Clock, ClipboardList } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDateTime } from '@/lib/utils';

interface Occurrence {
  id: number;
  scheduledAt: string;
  status: string;
  event: {
    id: number;
    title: string;
    description: string;
    type: string;
    assignedToId: number | null;
  };
}

const DAY_MS = 86_400_000;

function startOfDay(d: Date): Date {
  const copy = new Date(d);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function dayLabel(d: Date, today: Date): string {
  const diff = Math.round((startOfDay(d).getTime() - today.getTime()) / DAY_MS);
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Mañana';
  return d.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' }).replace('.', '');
}

export default function AgendaWidget() {
  const { data: session } = useSession();
  const [items, setItems] = useState<Occurrence[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [today] = useState(() => startOfDay(new Date()));
  const myId = Number(session?.user?.id ?? 0);

  useEffect(() => {
    const from = new Date(today.getTime() - 7 * DAY_MS);
    const to = new Date(today.getTime() + 7 * DAY_MS + DAY_MS - 1);
    fetch(`/api/calendar/occurrences?from=${from.toISOString()}&to=${to.toISOString()}`, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error('bad');
        const data = await res.json();
        setItems(Array.isArray(data.occurrences) ? data.occurrences : []);
      })
      .catch(() => setError('No se pudo cargar el calendario'))
      .finally(() => setLoading(false));
  }, [today]);

  const { overdue, grouped } = useMemo(() => {
    const pending = items.filter((o) => o.status === 'pending');
    const late: Occurrence[] = [];
    const map = new Map<string, Occurrence[]>();
    for (const o of pending) {
      const when = new Date(o.scheduledAt);
      if (isNaN(when.getTime())) continue;
      if (when < today) {
        late.push(o);
        continue;
      }
      const key = dayKey(when);
      const list = map.get(key);
      if (list) list.push(o);
      else map.set(key, [o]);
    }
    const groups = Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, list]) => ({
        key,
        label: dayLabel(new Date(list[0].scheduledAt), today),
        list: list.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)),
      }));
    late.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
    return { overdue: late, grouped: groups };
  }, [items, today]);

  const total = overdue.length + grouped.reduce((acc, g) => acc + g.list.length, 0);

  return (
    <Card className="flex h-full flex-col">
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle className="flex items-center gap-2 text-body font-medium text-fg">
          <CalendarDays className="h-4 w-4 text-fg-subtle" aria-hidden />
          Calendario y tareas
          {!loading && total > 0 && (
            <span className="font-mono text-caption font-normal text-fg-subtle tabular-nums">{total}</span>
          )}
        </CardTitle>
        <Link href="/calendar" className="text-small font-medium text-brand-strong underline-offset-2 hover:underline">
          Abrir calendario
        </Link>
      </CardHeader>
      <CardContent className="flex-1">
        {loading ? (
          <div className="space-y-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        ) : error ? (
          <p className="text-small text-danger-700">{error}</p>
        ) : total === 0 ? (
          <p className="text-small text-fg-muted">
            Sin tareas ni recordatorios pendientes. Agenda uno desde{' '}
            <Link href="/calendar" className="font-medium text-brand-strong underline underline-offset-2">
              Calendario
            </Link>
            .
          </p>
        ) : (
          <div className="space-y-3">
            {overdue.length > 0 && (
              <div>
                <p className="pb-1 text-caption font-medium text-danger-700">Atrasadas</p>
                <ul className="divide-y divide-line/60 border-t border-line/60">
                  {overdue.map((o) => (
                    <AgendaRow key={o.id} occ={o} myId={myId} overdue />
                  ))}
                </ul>
              </div>
            )}
            {grouped.map((g) => (
              <div key={g.key}>
                <p className="pb-1 text-caption font-medium text-fg-subtle">{g.label}</p>
                <ul className="divide-y divide-line/60 border-t border-line/60">
                  {g.list.map((o) => (
                    <AgendaRow key={o.id} occ={o} myId={myId} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function AgendaRow({ occ, myId, overdue = false }: { occ: Occurrence; myId: number; overdue?: boolean }) {
  const isTask = occ.event.type === 'task';
  const mine = occ.event.assignedToId !== null && occ.event.assignedToId === myId;
  const time = new Date(occ.scheduledAt);
  const hhmm = time.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
  return (
    <li className="flex items-start gap-2 py-2">
      {isTask ? (
        <ClipboardList className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${mine ? 'text-primary' : 'text-fg-subtle'}`} aria-hidden />
      ) : (
        <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-fg-subtle" aria-hidden />
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-small font-medium text-fg">
          {occ.event.title}
          {mine && <span className="ml-1.5 text-caption font-normal text-brand-strong">para ti</span>}
        </p>
        <p className="truncate text-caption text-fg-subtle">
          {overdue ? formatDateTime(occ.scheduledAt) : hhmm}
          {occ.event.assignedToId !== null && !mine ? ' · asignada' : ''}
          {occ.event.description ? ` · ${occ.event.description}` : ''}
        </p>
      </div>
    </li>
  );
}
