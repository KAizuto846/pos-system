'use client';

// Ventana de mensajes y anuncios (DISENO-MEJORAS-13 §8.6) — ADMIN.
// Tabs: Campañas (borradores), Mensajes (bitácora) y Propuestas (motor §8.4).
// El motor NO ejecuta: «Crear campaña» abre un borrador con el texto precargado.

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Megaphone, Sparkles, MessageSquare, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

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
 body?: string;
 edited?: boolean;
}
interface Campaign { id: number; name: string; goal: string; status: string; channel: string; body: string; dailyCap: number; createdAt: string; mediaPath?: string; _count?: { recipients: number }; recipientStats?: Record<string, number> }
interface Audience { reachable: number; withPhone: number; withOptIn: number; excludedByOptIn: number }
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
 const [sugLimit, setSugLimit] = useState(20);
  const [audiences, setAudiences] = useState<Record<number, Audience>>({});
  const [busyCampaign, setBusyCampaign] = useState<number | null>(null);
  const [msgFilter, setMsgFilter] = useState<'todos' | 'ok' | 'error' | 'whatsapp' | 'email'>('todos');
  const [expandedMsg, setExpandedMsg] = useState<number | null>(null);
 // Edición de propuestas (ProposalOverride)
 const [editing, setEditing] = useState<string | null>(null);
 const [editForm, setEditForm] = useState({ title: '', reason: '', discountPct: '', body: '', audienceHint: '' });
 // Propuesta del agente antes de generar la imagen
 const [propCampaign, setPropCampaign] = useState<Campaign | null>(null);
 const [proposal, setProposal] = useState<{ title: string; body: string; prompt: string; discountPct: number | null; source: string } | null>(null);
 const [propLoading, setPropLoading] = useState(false);
 const [propSaving, setPropSaving] = useState(false);
 // Crear publicidad (campaña nueva)
 const [showCreate, setShowCreate] = useState(false);
 const [newCamp, setNewCamp] = useState({ name: '', body: '', goal: 'dar_a_conocer', channel: 'whatsapp' });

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

  const campaignAction = async (c: Campaign, action: string) => {
    if (action === 'launch' && !window.confirm(`¿Lanzar «${c.name}»? Se enviarán mensajes a los clientes del segmento con consentimiento (se puede pausar).`)) return;
    setBusyCampaign(c.id);
    try {
      const res = await fetch(`/api/campaigns/${c.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'No se pudo completar la acción');
      toast.success(action === 'launch' ? 'Campaña lanzada' : action === 'pause' ? 'Campaña pausada' : action === 'resume' ? 'Campaña reanudada' : action === 'retry' ? 'Fallidos devueltos a pendientes' : 'Campaña cancelada');
      void load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error');
    } finally {
      setBusyCampaign(null);
    }
  };

  const loadAudience = async (c: Campaign) => {
    const res = await fetch(`/api/campaigns/${c.id}`, { cache: 'no-store' });
    const d = await res.json().catch(() => ({}));
    if (res.ok && d.audience) setAudiences((prev) => ({ ...prev, [c.id]: d.audience as Audience }));
  };

  const drawCanvasPiece = (c: Campaign) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1080;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#111827';
    ctx.fillRect(0, 0, 1080, 1080);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(0, 0, 1080, 18);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 64px Arial';
    ctx.fillText(c.name.slice(0, 26), 70, 200);
    ctx.font = '40px Arial';
    ctx.fillStyle = '#e5e7eb';
    const words = c.body.replace(/\{\{[^}]+\}\}/g, '').split(' ');
    let line = '';
    let y = 300;
    for (const w of words) {
      if ((line + w).length > 34) { ctx.fillText(line, 70, y); line = w + ' '; y += 56; }
      else line += w + ' ';
    }
    ctx.fillText(line, 70, y);
    ctx.fillStyle = '#f59e0b';
    ctx.font = 'bold 46px Arial';
    ctx.fillText('Te esperamos', 70, 980);
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `campana-${c.id}.png`;
    a.click();
  };

  const generateImage = async (c: Campaign) => {
    setBusyCampaign(c.id);
    try {
      const res = await fetch(`/api/campaigns/${c.id}/image`, { method: 'POST' });
      const d = await res.json().catch(() => ({}));
      if (res.status === 409 || d.needsCanvas) {
        drawCanvasPiece(c);
        toast('Sin modelo de imágenes: pieza descargada con canvas');
        return;
      }
      if (!res.ok) throw new Error(d.error || 'No se pudo generar la imagen');
      toast.success('Imagen generada');
      void load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error');
    } finally {
      setBusyCampaign(null);
    }
  };

  const loadMessages = async (f: 'todos' | 'ok' | 'error' | 'whatsapp' | 'email') => {
    setMsgFilter(f);
    const q = f === 'todos' ? '' : f === 'ok' || f === 'error' ? `&result=${f}` : `&channel=${f}`;
    const r = await fetch(`/api/messages?limit=100${q}`, { cache: 'no-store' });
    if (r.ok) setMessages((await r.json()).messages ?? []);
  };

  const suggestionKey = (s: Suggestion) => `${s.kind}:${s.productId ?? 0}`;

 const startEdit = (s: Suggestion) => {
 const k = suggestionKey(s);
 setEditing(k);
 setEditForm({
 title: s.title,
 reason: s.reason,
 discountPct: String(s.discountPct),
 body: s.body || '',
 audienceHint: s.audienceHint,
 });
 };

 const saveEdit = async (s: Suggestion) => {
 const k = suggestionKey(s);
 try {
 const res = await fetch('/api/promotions/suggestions', {
 method: 'PUT',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({
 kind: s.kind,
 productId: s.productId ?? null,
 title: editForm.title,
 reason: editForm.reason,
 discountPct: editForm.discountPct === '' ? null : Number(editForm.discountPct),
 body: editForm.body,
 audienceHint: editForm.audienceHint,
 }),
 });
 const d = await res.json().catch(() => ({}));
 if (!res.ok) throw new Error(d.error || 'No se pudo guardar');
 toast.success('Propuesta actualizada');
 setEditing(null);
 void load();
 } catch (e) {
 toast.error(e instanceof Error ? e.message : 'Error');
 }
 };

 const resetEdit = async (s: Suggestion) => {
 try {
 const res = await fetch('/api/promotions/suggestions', {
 method: 'PUT',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ kind: s.kind, productId: s.productId ?? null, reset: true }),
 });
 if (!res.ok) throw new Error('No se pudo restaurar');
 toast.success('Propuesta restaurada');
 setEditing(null);
 void load();
 } catch (e) {
 toast.error(e instanceof Error ? e.message : 'Error');
 }
 };

 // Abre la propuesta del agente ANTES de generar la imagen.
 const openProposal = async (c: Campaign) => {
 setPropCampaign(c);
 setProposal(null);
 setPropLoading(true);
 try {
 const res = await fetch(`/api/campaigns/${c.id}/proposal`, { method: 'POST' });
 const d = await res.json().catch(() => ({}));
 if (!res.ok) throw new Error(d.error || 'No se pudo generar la propuesta');
 setProposal(d.proposal);
 } catch (e) {
 toast.error(e instanceof Error ? e.message : 'Error');
 setPropCampaign(null);
 } finally {
 setPropLoading(false);
 }
 };

 const confirmProposal = async () => {
 if (!propCampaign || !proposal) return;
 setPropSaving(true);
 try {
 // 1) guardar los datos editados de la campaña
 await fetch(`/api/campaigns/${propCampaign.id}`, {
 method: 'PUT',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ name: proposal.title, body: proposal.body }),
 }).catch(() => undefined);
 // 2) generar la imagen con el prompt confirmado
 const res = await fetch(`/api/campaigns/${propCampaign.id}/image`, {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ prompt: proposal.prompt }),
 });
 const d = await res.json().catch(() => ({}));
 if (res.status === 409 || d.needsCanvas) {
 drawCanvasPiece({ ...propCampaign, name: proposal.title, body: proposal.body });
 toast('Sin modelo de imágenes: pieza descargada con canvas');
 setPropCampaign(null);
 setProposal(null);
 return;
 }
 if (!res.ok) throw new Error(d.error || 'No se pudo generar la imagen');
 toast.success('Imagen generada');
 setPropCampaign(null);
 setProposal(null);
 setTab('campanas');
 void load();
 } catch (e) {
 toast.error(e instanceof Error ? e.message : 'Error');
 } finally {
 setPropSaving(false);
 }
 };

 const createPublicidad = async () => {
 try {
 const res = await fetch('/api/campaigns', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify(newCamp),
 });
 const d = await res.json().catch(() => ({}));
 if (!res.ok) throw new Error(d.error || 'No se pudo crear');
 setShowCreate(false);
 setNewCamp({ name: '', body: '', goal: 'dar_a_conocer', channel: 'whatsapp' });
 toast.success('Publicidad creada en borrador');
 await load();
 void openProposal(d as Campaign);
 } catch (e) {
 toast.error(e instanceof Error ? e.message : 'Error');
 }
 };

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
 {tab === 'campanas' && (
 <Button variant="secondary" size="sm" onClick={() => setShowCreate(true)}>
 <Plus className="mr-1 h-3.5 w-3.5" /> Crear publicidad
 </Button>
 )}
      </div>

      {loading ? (
        <p className="text-[14px] text-fg-muted">Cargando…</p>
      ) : tab === 'propuestas' ? (
        suggestions.length === 0 ? (
          <Card><CardContent className="py-8 text-center text-[14px] text-fg-muted">Hoy no hay promociones que el motor considere útiles: nada por vencer, sin exceso de inventario ni clientes inactivos suficientes.</CardContent></Card>
        ) : (
          <div className="space-y-3">
            {suggestions.slice(0, sugLimit).map((s, i) => (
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
 {editing === suggestionKey(s) ? (
 <div className="space-y-2 rounded-md border border-line bg-surface-2 p-3">
 <div className="grid gap-2 sm:grid-cols-2">
 <div className="space-y-1"><Label className="text-xs">Título</Label><Input value={editForm.title} onChange={(e) => setEditForm({ ...editForm, title: e.target.value })} /></div>
 <div className="space-y-1"><Label className="text-xs">Descuento propuesto (%)</Label><Input type="number" min={0} max={90} value={editForm.discountPct} onChange={(e) => setEditForm({ ...editForm, discountPct: e.target.value })} /></div>
 <div className="space-y-1 sm:col-span-2"><Label className="text-xs">Motivo</Label><Input value={editForm.reason} onChange={(e) => setEditForm({ ...editForm, reason: e.target.value })} /></div>
 <div className="space-y-1 sm:col-span-2"><Label className="text-xs">Texto del anuncio (borrador de campaña)</Label><Input value={editForm.body} onChange={(e) => setEditForm({ ...editForm, body: e.target.value })} placeholder="Hola {{nombre}}: …" /></div>
 <div className="space-y-1 sm:col-span-2"><Label className="text-xs">Audiencia sugerida</Label><Input value={editForm.audienceHint} onChange={(e) => setEditForm({ ...editForm, audienceHint: e.target.value })} /></div>
 </div>
 <div className="flex flex-wrap gap-2">
 <Button size="sm" onClick={() => void saveEdit(s)}>Guardar propuesta</Button>
 <Button size="sm" variant="secondary" onClick={() => setEditing(null)}>Cancelar</Button>
 <Button size="sm" variant="ghost" onClick={() => void resetEdit(s)}>Restaurar</Button>
 </div>
 </div>
 ) : (
 <p className="text-[12px] text-fg-subtle">Audiencia sugerida: {s.audienceHint}{s.edited ? ' · editada' : ''}</p>
 )}
 <div className="flex flex-wrap gap-2">
 {editing !== suggestionKey(s) && (
 <Button size="sm" variant="secondary" onClick={() => startEdit(s)}>Editar propuesta</Button>
 )}
 <Button size="sm" onClick={() => void createCampaign(s)} disabled={creating === s.title}>
 {creating === s.title ? 'Creando…' : 'Crear campaña (borrador)'}
 </Button>
 </div>
                </CardContent>
              </Card>
            ))}
 {suggestions.length > sugLimit && (
 <div className="flex justify-center pt-2">
 <Button variant="secondary" size="sm" onClick={() => setSugLimit((n) => n + 20)}>
 Mostrar más propuestas ({suggestions.length - sugLimit} restantes)
 </Button>
 </div>
 )}
          </div>
        )
      ) : tab === 'campanas' ? (
        campaigns.length === 0 ? (
          <Card><CardContent className="py-8 text-center text-[14px] text-fg-muted">Aún no hay campañas. Convierte una propuesta en borrador desde la pestaña «Propuestas».</CardContent></Card>
        ) : (
          <div className="space-y-3">
            {campaigns.map((c) => {
              const st = c.recipientStats ?? {};
              const sent = st.sent ?? 0;
              const failed = st.failed ?? 0;
              const pending = st.pending ?? 0;
              const optedOut = st.opted_out ?? 0;
              const total = sent + failed + pending + optedOut;
              const aud = audiences[c.id];
              return (
                <Card key={c.id}>
                  <CardContent className="space-y-2 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[15px] font-medium text-fg">{c.name}</p>
                      <Badge>{c.status === 'draft' ? 'Borrador' : c.status === 'running' ? 'Enviando' : c.status === 'paused' ? 'Pausada' : c.status === 'done' ? 'Terminada' : c.status === 'cancelled' ? 'Cancelada' : c.status}</Badge>
                      <Badge>{c.channel}</Badge>
                    </div>
                    <p className="text-[13px] text-fg-muted">{c.body}</p>
                    {total > 0 && (
                      <div className="space-y-1">
                        <div className="h-2 w-full overflow-hidden rounded bg-surface-2">
                          <div className="h-full bg-ok-600" style={{ width: `${Math.round((sent / total) * 100)}%` }} />
                        </div>
                        <p className="text-[12px] text-fg-subtle">Enviados {sent} · fallidos {failed} · pendientes {pending} · sin consentimiento {optedOut} (tope diario {c.dailyCap})</p>
                      </div>
                    )}
                    {aud && (
                      <p className="text-[12px] text-fg-muted">Alcance: {aud.reachable} clientes · con teléfono {aud.withPhone} · con consentimiento {aud.withOptIn} (excluidos {aud.excludedByOptIn})</p>
                    )}
                    <p className="text-[12px] text-fg-subtle">Objetivo: {c.goal} · {new Date(c.createdAt).toLocaleDateString('es-MX')}</p>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="secondary" onClick={() => void loadAudience(c)}>Ver alcance</Button>
                      <Button size="sm" variant="secondary" onClick={() => (c.mediaPath ? window.open(`/api/campaigns/${c.id}/image`, '_blank') : void openProposal(c))} disabled={busyCampaign === c.id}>{c.mediaPath ? 'Ver imagen' : 'Crear publicidad'}</Button>
                      {c.status === 'draft' || c.status === 'paused' ? (
                        <Button size="sm" onClick={() => void campaignAction(c, c.status === 'paused' ? 'resume' : 'launch')} disabled={busyCampaign === c.id}>{c.status === 'paused' ? 'Reanudar' : 'Lanzar'}</Button>
                      ) : null}
                      {c.status === 'running' && (
                        <Button size="sm" variant="outline" onClick={() => void campaignAction(c, 'pause')} disabled={busyCampaign === c.id}>Pausar</Button>
                      )}
                      {failed > 0 && (
                        <Button size="sm" variant="ghost" onClick={() => void campaignAction(c, 'retry')} disabled={busyCampaign === c.id}>Reintentar fallidos</Button>
                      )}
                      {c.status !== 'cancelled' && c.status !== 'done' && (
                        <Button size="sm" variant="ghost" onClick={() => void campaignAction(c, 'cancel')} disabled={busyCampaign === c.id}>Cancelar</Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )
      ) : (
      <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
      {([['todos', 'Todos'], ['ok', 'Enviados'], ['error', 'Con error'], ['whatsapp', 'WhatsApp'], ['email', 'Correo']] as const).map(([k, label]) => (
      <Button key={k} size="sm" variant={msgFilter === k ? 'default' : 'secondary'} onClick={() => void loadMessages(k)}>{label}</Button>
      ))}
      </div>
      {messages.length === 0 ? (
      <Card><CardContent className="py-6 text-center text-[13px] text-fg-muted">No hay mensajes con este filtro.</CardContent></Card>
      ) : messages.map((m) => (
      <Card key={m.id}>
      <CardContent className="space-y-1 py-2 text-[13px]">
      <button type="button" className="flex w-full flex-wrap items-center gap-2 text-left" onClick={() => setExpandedMsg(expandedMsg === m.id ? null : m.id)}>
      <Badge>{m.channel}</Badge>
      <span className="text-fg-subtle">{new Date(m.createdAt).toLocaleString('es-MX')}</span>
      <span className="text-fg-muted">{m.phoneMasked || '—'}</span>
      <span className="text-fg">{m.text.slice(0, 90)}{m.text.length > 90 ? '…' : ''}</span>
      <Badge className={m.result === 'ok' ? 'bg-ok-600 text-white' : 'bg-danger-600 text-white'}>{m.result}</Badge>
      </button>
      {expandedMsg === m.id && (
      <p className="whitespace-pre-wrap rounded bg-surface-2 p-2 text-fg-muted">{m.text}</p>
      )}
      </CardContent>
      </Card>
      ))}
      </div>
      )}

 {/* Crear publicidad */}
 {showCreate && (
 <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setShowCreate(false)}>
 <div className="w-full max-w-md space-y-3 rounded-xl border border-line bg-surface p-4" onClick={(e) => e.stopPropagation()}>
 <h3 className="text-[16px] font-semibold text-fg">Crear publicidad</h3>
 <div className="space-y-1"><Label className="text-xs">Nombre</Label><Input value={newCamp.name} onChange={(e) => setNewCamp({ ...newCamp, name: e.target.value })} placeholder="Ej. Promo fin de semana" /></div>
 <div className="space-y-1"><Label className="text-xs">Texto del anuncio</Label><Input value={newCamp.body} onChange={(e) => setNewCamp({ ...newCamp, body: e.target.value })} placeholder="Hola {{nombre}}: …" /></div>
 <div className="grid grid-cols-2 gap-2">
 <div className="space-y-1"><Label className="text-xs">Objetivo</Label>
 <select className="h-9 w-full rounded-md border border-line bg-surface px-2 text-sm text-fg" value={newCamp.goal} onChange={(e) => setNewCamp({ ...newCamp, goal: e.target.value })}>
 <option value="dar_a_conocer">Dar a conocer</option><option value="liquidar_stock">Liquidar stock</option><option value="atraer_inactivos">Atraer inactivos</option><option value="aclarar_vencimiento">Aclarar vencimiento</option>
 </select></div>
 <div className="space-y-1"><Label className="text-xs">Canal</Label>
 <select className="h-9 w-full rounded-md border border-line bg-surface px-2 text-sm text-fg" value={newCamp.channel} onChange={(e) => setNewCamp({ ...newCamp, channel: e.target.value })}>
 <option value="whatsapp">WhatsApp</option><option value="email">Correo</option><option value="ambos">Ambos</option>
 </select></div>
 </div>
 <div className="flex justify-end gap-2 pt-1">
 <Button variant="secondary" size="sm" onClick={() => setShowCreate(false)}>Cancelar</Button>
 <Button size="sm" onClick={() => void createPublicidad()} disabled={!newCamp.name.trim() || !newCamp.body.trim()}>Crear y proponer imagen</Button>
 </div>
 </div>
 </div>
 )}

 {/* Propuesta del agente antes de generar la imagen */}
 {propCampaign && (
 <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => { setPropCampaign(null); setProposal(null); }}>
 <div className="w-full max-w-lg space-y-3 rounded-xl border border-line bg-surface p-4" onClick={(e) => e.stopPropagation()}>
 <div>
 <h3 className="text-[16px] font-semibold text-fg">Propuesta de publicidad</h3>
 <p className="text-[12px] text-fg-muted">Campaña: {propCampaign.name}. Revisa y ajusta antes de generar la imagen.</p>
 </div>
 {propLoading || !proposal ? (
 <p className="text-[13px] text-fg-muted">El agente está preparando la propuesta…</p>
 ) : (
 <div className="space-y-2">
 <Badge>{proposal.source === 'agente' ? 'Propuesta del agente' : 'Plantilla (agente no configurado)'}</Badge>
 <div className="space-y-1"><Label className="text-xs">Título / nombre de la publicidad</Label><Input value={proposal.title} onChange={(e) => setProposal({ ...proposal, title: e.target.value })} /></div>
 <div className="space-y-1"><Label className="text-xs">Texto del anuncio</Label><Input value={proposal.body} onChange={(e) => setProposal({ ...proposal, body: e.target.value })} /></div>
 <div className="space-y-1"><Label className="text-xs">Descripción para la imagen (prompt)</Label>
 <textarea className="min-h-[80px] w-full rounded-md border border-line bg-surface p-2 text-[13px] text-fg" value={proposal.prompt} onChange={(e) => setProposal({ ...proposal, prompt: e.target.value })} />
 </div>
 <div className="flex justify-end gap-2 pt-1">
 <Button variant="secondary" size="sm" onClick={() => { setPropCampaign(null); setProposal(null); }}>Cancelar</Button>
 <Button size="sm" onClick={() => void confirmProposal()} disabled={propSaving}>{propSaving ? 'Generando…' : 'Confirmar y generar imagen'}</Button>
 </div>
 </div>
 )}
 </div>
 </div>
 )}

    </div>
  );
}
