'use client';

// Administración → Agente de IA (DISENO-MEJORAS-13 §5.2.1). Aquí se pone URL
// compatible con OpenAI, modelo y API key (la key nunca vuelve completa al
// navegador). Incluye prueba de conexión y una caja para conversar.

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Bot, PlugZap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

interface Cfg {
  baseUrl: string;
  model: string;
  temperature: number;
  maxTokens: number;
  maxSteps: number;
 imageModel: string;
  enabled: boolean;
  apiKeyMasked: string;
  hasKey: boolean;
}

interface Probe { ok: boolean; status?: number; message: string; models?: string[] }

export default function AgenteIaPage() {
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [probe, setProbe] = useState<Probe | null>(null);
  const [chat, setChat] = useState<Array<{ role: 'user' | 'assistant'; content: string; tools?: string[] }>>([]);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [conversationId, setConversationId] = useState<number | null>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/agent/config', { cache: 'no-store' });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(d.error || 'No se pudo cargar la configuración');
      return;
    }
    setCfg(d as Cfg);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const save = async (test: boolean) => {
    if (!cfg) return;
    setSaving(true);
    try {
      const res = await fetch('/api/agent/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl: cfg.baseUrl,
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
          model: cfg.model,
          temperature: cfg.temperature,
          maxTokens: cfg.maxTokens,
          maxSteps: cfg.maxSteps,
 imageModel: cfg.imageModel ?? '',
          enabled: cfg.enabled,
          test,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'No se pudo guardar');
      setCfg(d as Cfg);
      setApiKey('');
      if (d.probe) setProbe(d.probe as Probe);
      toast.success(test ? (d.probe?.ok ? 'Guardado y conexión correcta' : 'Guardado, pero la prueba falló') : 'Guardado');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error');
    } finally {
      setSaving(false);
    }
  };

  const ask = async () => {
    const q = question.trim();
    if (!q) return;
    setAsking(true);
    setChat((prev) => [...prev, { role: 'user', content: q }]);
    setQuestion('');
    try {
      const res = await fetch('/api/agent/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: q, conversationId }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'No se pudo consultar');
      setConversationId(d.conversationId ?? null);
      setChat((prev) => [...prev, { role: 'assistant', content: d.reply || '(sin respuesta)', tools: d.tools || [] }]);
    } catch (e) {
      setChat((prev) => [...prev, { role: 'assistant', content: e instanceof Error ? e.message : 'Error' }]);
    } finally {
      setAsking(false);
    }
  };

  if (!cfg) return <p className="text-[14px] text-fg-muted">Cargando…</p>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] font-semibold text-fg">Agente de IA</h1>
        <p className="text-[15px] text-fg-muted">
          Solo lectura: consulta ventas, stock, pedidos y clientes. No puede modificar ni borrar nada.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-[17px]"><Bot className="h-4 w-4" /> Proveedor compatible con OpenAI</CardTitle>
          <CardDescription>La clave se guarda cifrada y solo se muestra enmascarada.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1 sm:col-span-2">
            <Label>URL base</Label>
            <Input value={cfg.baseUrl} onChange={(e) => setCfg({ ...cfg, baseUrl: e.target.value })} placeholder="https://api.ejemplo.com/v1" />
          </div>
          <div className="space-y-1">
            <Label>Modelo</Label>
            <Input value={cfg.model} onChange={(e) => setCfg({ ...cfg, model: e.target.value })} placeholder="nombre-del-modelo" />
          </div>
          <div className="space-y-1">
            <Label>API key {cfg.hasKey ? `(guardada: ${cfg.apiKeyMasked})` : '(sin guardar)'}</Label>
            <Input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={cfg.hasKey ? 'Déjalo vacío para conservarla' : 'Pega la clave'} autoComplete="off" />
          </div>
          <div className="space-y-1"><Label>Temperatura</Label><Input type="number" step="0.1" min={0} max={2} value={cfg.temperature} onChange={(e) => setCfg({ ...cfg, temperature: Number(e.target.value) })} /></div>
          <div className="space-y-1"><Label>Máx. tokens</Label><Input type="number" min={100} max={4000} value={cfg.maxTokens} onChange={(e) => setCfg({ ...cfg, maxTokens: Number(e.target.value) })} /></div>
          <div className="space-y-1"><Label>Máx. pasos (tools)</Label><Input type="number" min={1} max={10} value={cfg.maxSteps} onChange={(e) => setCfg({ ...cfg, maxSteps: Number(e.target.value) })} /></div>
 <div className="space-y-1"><Label>Modelo de imágenes (opcional)</Label><Input value={cfg.imageModel ?? ''} onChange={(e) => setCfg({ ...cfg, imageModel: e.target.value })} placeholder="p. ej. flux-3.0-klein" /><p className="text-[11px] text-fg-subtle">Si queda vacío, las piezas de campaña se hacen con canvas en el navegador.</p></div>
          <div className="flex items-end">
            <label className="flex items-center gap-2 text-[13px] text-fg-muted">
              <input type="checkbox" className="h-4 w-4" checked={cfg.enabled} onChange={(e) => setCfg({ ...cfg, enabled: e.target.checked })} />
              Agente activado
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
            <Button onClick={() => void save(false)} disabled={saving}>{saving ? 'Guardando…' : 'Guardar'}</Button>
            <Button variant="secondary" onClick={() => void save(true)} disabled={saving}>
              <PlugZap className="mr-1 h-4 w-4" /> Guardar y probar conexión
            </Button>
          </div>
          {probe && (
            <div className={`sm:col-span-2 rounded-md border p-3 text-[13px] ${probe.ok ? 'border-ok-500/50 text-fg' : 'border-danger-500/50 text-danger-400'}`}>
              <p>{probe.message}</p>
              {probe.models && probe.models.length > 0 && (
                <p className="mt-1 text-[12px] text-fg-subtle">Modelos: {probe.models.slice(0, 12).join(', ')}{probe.models.length > 12 ? '…' : ''}</p>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-[17px]">Probar el agente</CardTitle>
          <CardDescription>Usa tu sesión y tu rol. Las respuestas se guardan en el historial de conversaciones.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="max-h-[320px] space-y-2 overflow-y-auto rounded-md border border-line p-3">
            {chat.length === 0 ? (
              <p className="text-[13px] text-fg-muted">Pregunta por ejemplo: «¿cuánto vendí esta semana?» o «¿qué productos están bajo mínimo?».</p>
            ) : (
              chat.map((m, i) => (
                <div key={i} className={m.role === 'user' ? 'text-right' : 'text-left'}>
                  <div className={`inline-block max-w-[90%] whitespace-pre-wrap rounded-lg px-3 py-2 text-[14px] ${m.role === 'user' ? 'bg-brand-strong/20 text-fg' : 'bg-surface-2 text-fg'}`}>
                    {m.content}
                  </div>
                  {m.tools && m.tools.length > 0 && (
                    <p className="mt-0.5 text-[11px] text-fg-subtle">Herramientas: {m.tools.join(', ')}</p>
                  )}
                </div>
              ))
            )}
          </div>
          <div className="flex gap-2">
            <Input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void ask(); } }}
              placeholder="Escribe tu pregunta…"
              disabled={asking}
            />
            <Button onClick={() => void ask()} disabled={asking || !cfg.enabled}>{asking ? 'Pensando…' : 'Preguntar'}</Button>
          </div>
          {!cfg.enabled && <p className="text-[12px] text-fg-subtle">Activa el agente y guarda para poder preguntar.</p>}
        </CardContent>
      </Card>
    </div>
  );
}
