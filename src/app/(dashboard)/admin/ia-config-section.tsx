'use client';

// Sección "Agente de IA — proveedor" de Administración. Configura URL
// compatible con OpenAI, modelo y API key (la key nunca vuelve completa al
// navegador). El chat vive en el globo global (AgentBubble).

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { PlugZap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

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

export function AiConfigSection() {
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [probe, setProbe] = useState<Probe | null>(null);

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
          ...(apiKey.trim() ? { apiKey } : {}),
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

  if (!cfg) return <p className="text-[14px] text-fg-muted">Cargando…</p>;

  return (
    <div className="grid gap-3 sm:grid-cols-2">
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
      <div className="space-y-1">
        <Label>Modelo de imágenes (opcional)</Label>
        <Input value={cfg.imageModel ?? ''} onChange={(e) => setCfg({ ...cfg, imageModel: e.target.value })} placeholder="p. ej. flux-3.0-klein" />
        <p className="text-[11px] text-fg-subtle">Se usa en Crear publicidad (Mensajes y anuncios). Si queda vacío, la pieza se hace con canvas.</p>
      </div>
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
    </div>
  );
}
