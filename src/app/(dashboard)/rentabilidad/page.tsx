'use client';

// Rentabilidad (DISENO-MEJORAS-13 §12) — solo ADMIN. Cada tarjeta trae su
// fórmula y el dato de origen; nada de frases motivacionales sin respaldo.

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { RefreshCw, TrendingUp, TrendingDown, Clock, Users, Boxes, Calculator } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { priceSimulation } from '@/lib/analytics/rentability';

type Data = {
  period: { from: string; to: string; revenue: number; refunds: number; cogs: number; netRevenue: number; grossMargin: number; marginPct: number | null; tickets: number; ticketAvg: number | null };
  breakEven: { fixedMonthly: number; variableRatio: number; assumedRatio: boolean; contributionRatio: number; amount: number | null; monthRevenue: number; progressPct: number | null; missing: number | null };
  immobilized: Array<{ productId: number; name: string; stock: number; cost: number; capital: number; sold30: number; coverageDays: number | null; rotation: number | null }>;
  restock: Array<{ productId: number; name: string; stock: number; coverageDays: number | null; rotation: number | null; marginPct: number; score: number }>;
  inactiveCustomers: Array<{ id: number; name: string; totalSpent: number; purchaseCount: number; daysSince: number | null }>;
  heatmap: { cells: Array<{ day: number; hour: number; count: number }>; dayTotals: number[]; hourTotals: number[]; max: number };
  valleyHours: Array<{ hour: number; count: number }>;
  affinity: Array<{ a: { id: number; name: string }; b: { id: number; name: string }; tickets: number; support: number; lift: number }>;
  ltv: { ticketAvg: number | null; purchasesPerYear: number; retention: number; value: number | null };
};

const money = (n: number) => `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const DAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

export default function RentabilidadPage() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);

  // Simulador de precio (supuesto explícito, no toca precios reales).
  const [simPrice, setSimPrice] = useState('100');
  const [simCost, setSimCost] = useState('60');
  const [simUnits, setSimUnits] = useState('50');
  const [simDelta, setSimDelta] = useState('10');
  const [simElast, setSimElast] = useState('-1');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const to = new Date();
      const from = new Date(to.getTime() - days * 86_400_000);
      const res = await fetch(`/api/analytics/rentability?from=${from.toISOString()}&to=${to.toISOString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Error al cargar rentabilidad');
      setData(json as Data);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al cargar rentabilidad');
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => { void load(); }, [load]);

  const sim = priceSimulation({
    price: Number(simPrice) || 0,
    cost: Number(simCost) || 0,
    units: Number(simUnits) || 0,
    deltaPct: Number(simDelta) || 0,
    elasticity: Number(simElast) || 0,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] font-semibold text-fg">Rentabilidad</h1>
          <p className="text-[15px] text-fg-muted">Margen, punto de equilibrio, rotación y recomendaciones con su dato de origen.</p>
        </div>
        <div className="flex items-center gap-2">
          <select
            className="h-10 rounded-md border border-line bg-surface px-3 text-[14px] text-fg"
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            <option value={30}>Últimos 30 días</option>
            <option value={90}>Últimos 90 días</option>
            <option value={180}>Últimos 180 días</option>
          </select>
          <Button variant="secondary" onClick={() => void load()} disabled={loading}>
            <RefreshCw className="mr-1 h-4 w-4" /> Actualizar
          </Button>
        </div>
      </div>

      {loading || !data ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 w-full" />)}
        </div>
      ) : (
        <>
          {/* KPIs del periodo */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-1"><CardDescription>Ingresos netos</CardDescription></CardHeader>
              <CardContent>
                <p className="text-[24px] font-semibold text-fg">{money(data.period.netRevenue)}</p>
                <p className="text-[12px] text-fg-muted">{data.period.tickets} tickets · reembolsos {money(data.period.refunds)}</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1"><CardDescription>Margen bruto</CardDescription></CardHeader>
              <CardContent>
                <p className="text-[24px] font-semibold text-fg">{money(data.period.grossMargin)}</p>
                <p className="text-[12px] text-fg-muted">
                  {data.period.marginPct === null ? '—' : `${data.period.marginPct.toFixed(1)} % · costo de ventas ${money(data.period.cogs)}`}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1"><CardDescription>Ticket promedio</CardDescription></CardHeader>
              <CardContent>
                <p className="text-[24px] font-semibold text-fg">{data.period.ticketAvg === null ? '—' : money(data.period.ticketAvg)}</p>
                <p className="text-[12px] text-fg-muted">ingresos ÷ tickets del periodo</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1"><CardDescription>LTV estimado</CardDescription></CardHeader>
              <CardContent>
                <p className="text-[24px] font-semibold text-fg">{data.ltv.value === null ? '—' : money(data.ltv.value)}</p>
                <p className="text-[12px] text-fg-muted">
                  ticket × {data.ltv.purchasesPerYear} compras/año · retención {(data.ltv.retention * 100).toFixed(0)} %
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Punto de equilibrio */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-[17px]"><Calculator className="h-4 w-4" /> Punto de equilibrio del mes</CardTitle>
              <CardDescription>
                gastos fijos {money(data.breakEven.fixedMonthly)} ÷ (1 − costo variable {Math.round(data.breakEven.variableRatio * 100)} %)
                {data.breakEven.assumedRatio ? ' · costo variable supuesto (sin ventas en el periodo)' : ''}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {data.breakEven.amount === null ? (
                <p className="text-[15px] text-fg-muted">Sin gastos fijos capturados o ratio inválido: no se puede calcular.</p>
              ) : (
                <>
                  <p className="text-[20px] font-semibold text-fg">
                    {money(data.breakEven.amount)}
                    <span className="ml-2 text-[14px] font-normal text-fg-muted">ventas necesarias al mes</span>
                  </p>
                  <div className="h-3 w-full overflow-hidden rounded-full bg-surface-2">
                    <div className="h-full rounded-full bg-brand-strong" style={{ width: `${Math.min(100, data.breakEven.progressPct ?? 0)}%` }} />
                  </div>
                  <p className="text-[13px] text-fg-muted">
                    Ventas del mes en curso: {money(data.breakEven.monthRevenue)} ({data.breakEven.progressPct ?? 0} %)
                    {data.breakEven.missing && data.breakEven.missing > 0 ? ` · faltan ${money(data.breakEven.missing)}` : ' · ya se cubrió'}
                  </p>
                </>
              )}
            </CardContent>
          </Card>

          {/* Capital inmovilizado y reposición */}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-[17px]"><Boxes className="h-4 w-4" /> Capital inmovilizado</CardTitle>
                <CardDescription>stock × costo, ordenado por dinero parado · cobertura = stock ÷ venta diaria (30 días)</CardDescription>
              </CardHeader>
              <CardContent className="space-y-1">
                {data.immobilized.length === 0 ? (
                  <p className="text-[14px] text-fg-muted">Sin stock activo.</p>
                ) : data.immobilized.map((p) => (
                  <div key={p.productId} className="flex items-center justify-between gap-2 border-b border-line py-1.5 text-[14px] last:border-0">
                    <span className="min-w-0 truncate text-fg">{p.name}</span>
                    <span className="shrink-0 text-fg-muted">
                      {money(p.capital)} · {p.stock} pzas · {p.coverageDays === null ? 'sin venta' : `${p.coverageDays} d`}
                    </span>
                  </div>
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-[17px]"><TrendingUp className="h-4 w-4" /> Reponer pronto</CardTitle>
                <CardDescription>cobertura &lt; 7 días · orden = rotación × margen (%)</CardDescription>
              </CardHeader>
              <CardContent className="space-y-1">
                {data.restock.length === 0 ? (
                  <p className="text-[14px] text-fg-muted">Nada por debajo de 7 días de cobertura.</p>
                ) : data.restock.map((p) => (
                  <div key={p.productId} className="flex items-center justify-between gap-2 border-b border-line py-1.5 text-[14px] last:border-0">
                    <span className="min-w-0 truncate text-fg">{p.name}</span>
                    <span className="shrink-0 text-fg-muted">
                      {p.coverageDays} d · rotación {p.rotation ?? '—'} · margen {p.marginPct} %
                    </span>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          {/* Horas valle + afinidad */}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-[17px]"><Clock className="h-4 w-4" /> Horas valle (60 días)</CardTitle>
                <CardDescription>horas con menos de 0.6× la media de tickets · total {data.heatmap.hourTotals.reduce((a, b) => a + b, 0)} tickets</CardDescription>
              </CardHeader>
              <CardContent>
                {data.valleyHours.length === 0 ? (
                  <p className="text-[14px] text-fg-muted">Sin horas por debajo del umbral (o sin ventas suficientes).</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {data.valleyHours.map((h) => (
                      <span key={h.hour} className="rounded-full border border-line px-3 py-1 text-[13px] text-fg-muted">
                        {String(h.hour).padStart(2, '0')}:00 · {h.count}
                      </span>
                    ))}
                  </div>
                )}
                <p className="mt-3 text-[12px] text-fg-muted">
                  Demo de la matriz día×hora (máx {data.heatmap.max} tickets en una celda):
                </p>
                <div className="mt-1 grid gap-0.5" style={{ gridTemplateColumns: '40px repeat(24, minmax(0, 1fr))' }}>
                  {Array.from({ length: 7 }).map((_, day) => (
                    <div key={day} className="contents">
                      <span className="text-[10px] text-fg-subtle">{DAYS[day]}</span>
                      {Array.from({ length: 24 }).map((__, hour) => {
                        const cell = data.heatmap.cells[day * 24 + hour];
                        const intensity = data.heatmap.max > 0 ? cell.count / data.heatmap.max : 0;
                        return (
                          <div
                            key={hour}
                            title={`${DAYS[day]} ${hour}:00 · ${cell.count}`}
                            className="h-3 rounded-sm"
                            style={{ backgroundColor: cell.count > 0 ? `rgba(16,185,129,${0.15 + intensity * 0.85})` : 'transparent' }}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-[17px]"><Users className="h-4 w-4" /> Se venden juntos (90 días)</CardTitle>
                <CardDescription>lift = soporte ÷ frecuencia · solo con lift &gt; 1.3 y al menos 3 tickets</CardDescription>
              </CardHeader>
              <CardContent className="space-y-1">
                {data.affinity.length === 0 ? (
                  <p className="text-[14px] text-fg-muted">Sin pares con afinidad suficiente.</p>
                ) : data.affinity.map((p) => (
                  <div key={`${p.a.id}-${p.b.id}`} className="flex items-center justify-between gap-2 border-b border-line py-1.5 text-[14px] last:border-0">
                    <span className="min-w-0 truncate text-fg">{p.a.name} + {p.b.name}</span>
                    <span className="shrink-0 text-fg-muted">lift {p.lift.toFixed(2)} · {p.tickets} tickets</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          {/* Clientes inactivos que valen */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-[17px]"><TrendingDown className="h-4 w-4" /> Clientes que valen y llevan 60+ días sin comprar</CardTitle>
              <CardDescription>top 20 % por gasto total · candidatos a campaña de reactivación</CardDescription>
            </CardHeader>
            <CardContent className="space-y-1">
              {data.inactiveCustomers.length === 0 ? (
                <p className="text-[14px] text-fg-muted">Ninguno.</p>
              ) : data.inactiveCustomers.map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-2 border-b border-line py-1.5 text-[14px] last:border-0">
                  <span className="min-w-0 truncate text-fg">{c.name}</span>
                  <span className="shrink-0 text-fg-muted">{money(c.totalSpent)} · {c.purchaseCount} compras · hace {c.daysSince ?? '—'} días</span>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Simulador de precio */}
          <Card>
            <CardHeader>
              <CardTitle className="text-[17px]">Simulador de precio</CardTitle>
              <CardDescription>
                Supuesto explícito: unidades nuevas = unidades × (1 + elasticidad × cambio%). No modifica ningún precio real.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-5">
                <div className="space-y-1"><Label>Precio</Label><Input type="number" value={simPrice} onChange={(e) => setSimPrice(e.target.value)} /></div>
                <div className="space-y-1"><Label>Costo</Label><Input type="number" value={simCost} onChange={(e) => setSimCost(e.target.value)} /></div>
                <div className="space-y-1"><Label>Unidades</Label><Input type="number" value={simUnits} onChange={(e) => setSimUnits(e.target.value)} /></div>
                <div className="space-y-1"><Label>Cambio %</Label><Input type="number" value={simDelta} onChange={(e) => setSimDelta(e.target.value)} /></div>
                <div className="space-y-1"><Label>Elasticidad</Label><Input type="number" step="0.1" value={simElast} onChange={(e) => setSimElast(e.target.value)} /></div>
              </div>
              <p className="text-[15px] text-fg">
                Precio {money(sim.newPrice)} · {sim.newUnits} unidades · ingreso {money(sim.revenue)} · margen {money(sim.margin)}{' '}
                <span className={sim.marginDelta >= 0 ? 'text-ok-600' : 'text-danger-600'}>
                  ({sim.marginDelta >= 0 ? '+' : ''}{money(sim.marginDelta)} vs. hoy)
                </span>
              </p>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
