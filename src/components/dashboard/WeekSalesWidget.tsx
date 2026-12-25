'use client';

// Widget "Ventas de la semana": una sola gráfica de barras con un solo acento
// — el día de hoy — y el resto en escalones neutros.
// Datos: GET /api/dashboard/sales-week.

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { BarChart3 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatCurrency } from '@/lib/utils';

interface DaySales {
  date: string;
  label: string;
  revenue: number;
  count: number;
}

export default function WeekSalesWidget() {
  const [days, setDays] = useState<DaySales[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/dashboard/sales-week', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error('bad');
        const data = await res.json();
        setDays(Array.isArray(data.days) ? data.days : []);
      })
      .catch(() => setError('No se pudieron cargar las ventas de la semana'))
      .finally(() => setLoading(false));
  }, []);

  const max = Math.max(1, ...days.map((d) => d.revenue));
  const total = days.reduce((acc, d) => acc + d.revenue, 0);
  const count = days.reduce((acc, d) => acc + d.count, 0);
  const best = days.reduce<DaySales | null>((acc, d) => (!acc || d.revenue > acc.revenue ? d : acc), null);
  const lastIdx = days.length - 1;

  return (
    <Card className="flex h-full flex-col">
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle className="flex items-center gap-2 text-body font-medium text-fg">
          <BarChart3 className="h-4 w-4 text-fg-subtle" aria-hidden />
          Ventas de los últimos 7 días
        </CardTitle>
        <Link href="/reports" className="text-small font-medium text-brand-strong underline-offset-2 hover:underline">
          Ver reportes
        </Link>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">
        {loading ? (
          <div className="space-y-2">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-4 w-1/3" />
          </div>
        ) : error ? (
          <p className="text-small text-danger-700">{error}</p>
        ) : (
          <>
            <div
              className="flex h-28 flex-1 items-end gap-2 border-b border-line/70"
              role="img"
              aria-label="Ingresos diarios de los últimos 7 días"
            >
              {days.map((d, idx) => {
                const pct = d.revenue > 0 ? Math.max(6, Math.round((d.revenue / max) * 100)) : 0;
                const isToday = idx === lastIdx;
                return (
                  <div
                    key={d.date}
                    className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
                    title={`${d.label} ${d.date}: ${formatCurrency(d.revenue)} (${d.count} venta${d.count === 1 ? '' : 's'})`}
                  >
                    <span className="font-mono text-caption text-fg-subtle tabular-nums">
                      {d.revenue > 0 ? `$${Math.round(d.revenue)}` : '—'}
                    </span>
                    <div
                      className={`w-full max-w-10 rounded-t-sm transition-colors ${
                        isToday ? 'bg-primary' : d.revenue > 0 ? 'bg-fg/15 group-hover:bg-fg/25' : 'bg-line/70'
                      }`}
                      style={{ height: `${Math.max(3, pct)}%` }}
                    />
                  </div>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pt-1.5 text-caption text-fg-subtle">
              {days.map((d, idx) => (
                <span key={d.date} className={`min-w-0 flex-1 text-center ${idx === lastIdx ? 'font-medium text-fg' : ''}`}>
                  {d.label}
                </span>
              ))}
            </div>
            <p className="mt-3 border-t border-line/60 pt-2 text-small text-fg-muted">
              Total:{' '}
              <span className="font-mono font-medium text-fg tabular-nums">{formatCurrency(total)}</span>
              {' '}· {count} venta{count === 1 ? '' : 's'}
              {best && best.revenue > 0 ? ` · mejor día ${best.label}` : ''}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
