'use client';

// Ventana de mensajes y anuncios (DISENO-MEJORAS-13 §8.6) — ADMIN.
// Tabs: Campañas (borradores), Mensajes (bitácora) y Propuestas (motor §8.4).
// El motor NO ejecuta: «Crear campaña» abre un borrador con el texto precargado.

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Megaphone, Sparkles, MessageSquare } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

interface Sim { unitsNew: number; marginNow: number; marginNew: number; note: string }
interface Suggestion {
  kind: string;
  productId?: number;
  productName?: string;
  title: string;
  reason: string;
  discountPct: number;
  marginNowPct: number;
  marginAfterPct: number;
  urgency: 'alta' | 'media' | 'baja';
  numbers: Record<string, number | string>;
  audienceHint: string;
  simulation?: Sim;
}
interface Campaign { id: number; name: string; goal: string; status: string; channel: string; body: string; dailyCap: number; createdAt: string; _count?: { recipients: number } }
interface Msg { id: number; channel: string; direction: string; phoneMasked: string; text: string; result: string; createdAt: string }

const KIND_LABEL: Record<string, string> = {
  caducidad: 'Caducidad',
  baja_rotacion: 'Baja rotación',
  stock_parado: 'Capital parado',
  inactivos: 'Clientes inactivos',
  manual: 'Manual',
};
const URGENCY_CLASS: Record<string, string> = {
  alta: 'bg-danger-600 text-white',
  media: 'bg-warn-600 text-white',
  baja: 'bg-surface-2 text-fg-muted',
};
const GOAL_BY_KIND: Record<string, string> = {
  caducidad: 'aclarar_vencimiento',
  baja_rotacion: 'liquidar_stock',
  stock_parado: 'liquidar_stock',
  inactivos: 'atraer_inactivos',
  manual: 'dar_a_conocer',
};

const money = (n: number) => '$' + (n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function MensajesPage() {
  const [tab, setTab] = useState<'campanas' | 'mensajes' | 'propuestas'>('propuestas');
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [s, c, m] = await Promise.all([
        fetch('/api/promotions/suggestions', { cache: 'no-store' }),
        fetch('/api/campaigns', { cache: 'no-store' }),
        fetch('/api/messages?limit=100', { cache: 'no-store' }),
      ]);
      if (s.ok) setSuggestions((await s.json()).suggestions ?? []);
      if (c.ok) setCampaigns((await c.json()).campaigns ?? []);
      if (m.ok) setMessages((await m.json()).messages ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const createCampaign = async (s: Suggestion) => {
    setCreating(s.title);
    try {
      const productPart = s.productName ? `${s.productName}` : 'tu compra';
      const body = `Hola {{nombre}}: ${productPart} con ${s.discountPct}% de descuento. ${s.kind === 'caducidad' ? 'Aprovecha antes de que caduque.' : 'Te esperamos en {{negocio}}.'}`;
      const res = await fetch('/api/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: s.title.slice(0, 100),
          goal: GOAL_BY_KIND[s.kind] ?? 'dar_a_conocer',
          channel: 'whatsapp',
          body,
          segment: { kind: s.kind, productId: s.productId ?? null, discountPct: s.discountPct },
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'No se pudo crear');
      toast.success('Campaña creada en borrador (no se ha enviado nada)');
      setTab('campanas');
      void load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error');
    } finally {
      setCreating(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] font-semibold text-fg">Mensajes y anuncios</h1>
        <p className="text-[15px] text-fg-muted">Propuestas con números, campañas en borrador y bitácora de lo enviado.</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button variant={tab === 'propuestas' ? 'default' : 'secondary'} size="sm" onClick={() => setTab('propuestas')}>
          <Sparkles className="mr-1 h-3.5 w-3.5" /> Propuestas
        </Button>
        <Button variant={tab === 'campanas' ? 'default' : 'secondary'} size="sm" onClick={() => setTab('campanas')}>
          <Megaphone className="mr-1 h-3.5 w-3.5" /> Campañas ({campaigns.length})
        </Button>
        <Button variant={tab === 'mensajes' ? 'default' : 'secondary'} size="sm" onClick={() => setTab('mensajes')}>
          <MessageSquare className="mr-1 h-3.5 w-3.5" /> Mensajes
        </Button>
      </div>

      {loading ? (
        <p className="text-[14px] text-fg-muted">Cargando…</p>
      ) : tab === 'propuestas' ? (
        suggestions.length === 0 ? (
          <Card><CardContent className="py-8 text-center text-[14px] text-fg-muted">Hoy no hay promociones que el motor considere útiles: nada por vencer, sin exceso de inventario ni clientes inactivos suficientes.</CardContent></Card>
        ) : (
          <div className="space-y-3">
            {suggestions.map((s, i) => (
              <Card key={i}>
                <CardContent className="space-y-2 py-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge className={URGENCY_CLASS[s.urgency]}>{s.urgency}</Badge>
                    <Badge>{KIND_LABEL[s.kind] ?? s.kind}</Badge>
                    <p className="text-[15px] font-medium text-fg">{s.title}</p>
                  </div>
                  <p className="text-[13px] text-fg-muted">{s.reason}</p>
                  <p className="text-[13px] text-fg">
                    Descuento propuesto: <strong>−{s.discountPct}%</strong>
                    {s.marginNowPct > 0 && <> · margen {s.marginNowPct}% → <strong>{s.marginAfterPct}%</strong></>}
                    {Object.entries(s.numbers).map(([k, v]) => (
                      <span key={k} className="ml-2 text-[12px] text-fg-subtle">{k}: {typeof v === 'number' ? v.toLocaleString('es-MX') : v}</span>
                    ))}
                  </p>
                  {s.simulation && (
                    <p className="text-[12px] text-fg-subtle">
                      Simulación: {s.simulation.unitsNew} piezas → margen {money(s.simulation.marginNew)} vs {money(s.simulation.marginNow)} hoy. {s.simulation.note}
                    </p>
                  )}
                  <p className="text-[12px] text-fg-subtle">Audiencia sugerida: {s.audienceHint}</p>
                  <Button size="sm" onClick={() => void createCampaign(s)} disabled={creating === s.title}>
                    {creating === s.title ? 'Creando…' : 'Crear campaña (borrador)'}
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        )
      ) : tab === 'campanas' ? (
        campaigns.length === 0 ? (
          <Card><CardContent className="py-8 text-center text-[14px] text-fg-muted">Aún no hay campañas. Convierte una propuesta en borrador desde la pestaña «Propuestas».</CardContent></Card>
        ) : (
          <div className="space-y-3">
            {campaigns.map((c) => (
              <Card key={c.id}>
                <CardContent className="space-y-1 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[15px] font-medium text-fg">{c.name}</p>
                    <Badge>{c.status === 'draft' ? 'Borrador' : c.status}</Badge>
                    <Badge>{c.channel}</Badge>
                  </div>
                  <p className="text-[13px] text-fg-muted">{c.body}</p>
                  <p className="text-[12px] text-fg-subtle">Objetivo: {c.goal} · tope diario {c.dailyCap} · {new Date(c.createdAt).toLocaleDateString('es-MX')} · no se ha enviado a nadie</p>
                </CardContent>
              </Card>
            ))}
          </div>
        )
      ) : messages.length === 0 ? (
        <Card><CardContent className="py-8 text-center text-[14px] text-fg-muted">La bitácora está vacía: todavía no se ha enviado ningún mensaje.</CardContent></Card>
      ) : (
        <div className="space-y-2">
          {messages.map((m) => (
            <Card key={m.id}>
              <CardContent className="flex flex-wrap items-center gap-2 py-2 text-[13px]">
                <Badge>{m.channel}</Badge>
                <span className="text-fg-subtle">{new Date(m.createdAt).toLocaleString('es-MX')}</span>
                <span className="text-fg-muted">{m.phoneMasked || '—'}</span>
                <span className="text-fg">{m.text.slice(0, 90)}</span>
                <Badge className={m.result === 'ok' ? 'bg-ok-600 text-white' : 'bg-danger-600 text-white'}>{m.result}</Badge>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
