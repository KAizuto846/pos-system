'use client';
import { useConfirm } from '@/components/ui/confirm-dialog';

// Administración → WhatsApp (DISENO-MEJORAS-13 §5.3): muestra el estado del
// puente (Baileys), el QR para vincular y la configuración de canal.

import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { MessageCircle, RefreshCw, Unlink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

interface Cfg { enabled: boolean; mode: 'bot' | 'self-chat'; allowedPhones: string; autoReply: boolean; stockDetail: boolean }
interface UserRow { id: number; name: string; username: string; role: string; whatsappPhone: string | null }
interface RuleRow { id: number; event: string; channel: string; target: string; active: boolean }
interface Status { connected: boolean; user?: string | null; name?: string | null; lastError?: string | null; hasQr?: boolean; pending?: number; error?: string }

export default function WhatsAppPage() {
 const confirm = useConfirm();
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [qrPng, setQrPng] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testTo, setTestTo] = useState('');
  const [testText, setTestText] = useState('Prueba desde el POS ');
  const [busy, setBusy] = useState(false);
  const [rules, setRules] = useState<Record<string, { active: boolean; target: string }>>({});
  const [users, setUsers] = useState<UserRow[]>([]);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async (withQr: boolean) => {
    try {
      const res = await fetch(`/api/whatsapp${withQr ? '?qr=1' : ''}`, { cache: 'no-store' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) return;
      setCfg(d.config);
      setStatus(d.status);
      if (d.qr) setQrPng(d.qr.png || null);
 else if (d.status?.connected) setQrPng(null);
      if (Array.isArray(d.users)) setUsers(d.users as UserRow[]);
    } catch {
      /* silencioso: se reintenta */
    }
  }, []);

  useEffect(() => {
    void load(true);
    void fetch('/api/notifications/rules', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.rules) return;
        const map: Record<string, { active: boolean; target: string }> = {};
        for (const r of d.rules as RuleRow[]) {
          if (r.channel === 'whatsapp') map[r.event] = { active: r.active, target: r.target || '' };
        }
        setRules(map);
      })
      .catch(() => undefined);
    // El QR de WhatsApp caduca: se refresca cada 4 s mientras no haya sesión.
    timer.current = setInterval(() => void load(true), 4_000);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [load]);

  const save = async () => {
    if (!cfg) return;
    setSaving(true);
    try {
      const res = await fetch('/api/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'config', ...cfg }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'No se pudo guardar');
      setCfg(d.config);
      setStatus(d.status);
      toast.success('Guardado');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error');
    } finally {
      setSaving(false);
    }
  };

  const sendTest = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'send', to: testTo, text: testText }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'No se pudo enviar');
      if (d.ok) toast.success('Mensaje enviado');
      else toast.error(d.error || 'No se pudo enviar (¿WhatsApp conectado?)');
      if (d.status) setStatus(d.status);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error');
    } finally {
      setBusy(false);
    }
  };

  const saveRule = async (event: string) => {
    const cur = rules[event] ?? { active: false, target: '' };
    const res = await fetch('/api/notifications/rules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event, channel: 'whatsapp', target: cur.target, active: cur.active }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(d.error || 'No se pudo guardar el aviso');
      return;
    }
    toast.success('Aviso guardado');
  };

  const bindUser = async (u: UserRow, phone: string) => {
    const res = await fetch('/api/whatsapp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'bind', userId: u.id, phone }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(d.error || 'No se pudo vincular');
      return;
    }
    setUsers(d.users || []);
    toast.success('Número vinculado');
  };

  const unlink = async () => {
    if (!(await confirm({ title: '¿Desvincular este WhatsApp?', body: 'Habrá que escanear el QR otra vez para volver a vincularlo.', confirmLabel: 'Desvincular WhatsApp', destructive: true }))) return;
    setBusy(true);
    try {
      const res = await fetch('/api/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'unlink' }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'No se pudo desvincular');
      toast.success('Sesión cerrada');
      setStatus(d.status);
      setQrPng(null);
      void load(true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error');
    } finally {
      setBusy(false);
    }
  };

  const connected = status?.connected === true;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-h1 font-semibold text-fg">WhatsApp</h1>
        <p className="text-body text-fg-muted">
          Número para el agente y para avisos (corte de turno, pedidos). Se vincula como WhatsApp Web.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-body"><MessageCircle className="h-4 w-4" /> Estado</CardTitle>
          <CardDescription>El puente corre como proceso aparte en este mismo equipo; si falla, el POS sigue funcionando.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {connected ? (
              <Badge className="bg-ok-700 text-canvas">Conectado</Badge>
            ) : status?.hasQr ? (
              <Badge className="bg-warn-700 text-canvas">Esperando escaneo del QR</Badge>
            ) : (
              <Badge>Desconectado</Badge>
            )}
            {connected && status?.user && <span className="text-small text-fg-muted">Número vinculado: {String(status.user).split(':')[0].replace(/@.*/, '')}</span>}
            {status && "error" in status && status.error && <span className="text-small text-danger-700">{status.error}</span>}
            {!connected && status?.lastError && <span className="text-small text-fg-subtle">Último error: {status.lastError}</span>}
          </div>

          {!connected && (
            <div className="flex flex-wrap items-start gap-4">
              <div className="rounded-lg border border-line bg-white p-2">
                {qrPng ? (
 <img src={qrPng} alt="Código QR de WhatsApp" width={240} height={240} />
 ) : (
 <div className="flex h-[240px] w-[240px] flex-col items-center justify-center gap-2 p-3 text-center text-small text-fg-subtle">
 {status && "error" in status && status.error ? (
 <>
 <span className="text-danger-700 dark:text-danger-700">No se pudo iniciar el puente de WhatsApp</span>
 <span className="text-caption">{status.error}</span>
 </>
 ) : (
 <>
 <span>Generando QR…</span>
 <span className="text-caption">Se actualiza automáticamente cada 4 s</span>
 </>
 )}
 </div>
 )}
              </div>
              <div className="max-w-md space-y-2 text-small text-fg-muted">
                <p><strong>1.</strong> En el teléfono: WhatsApp → Dispositivos vinculados → Vincular un dispositivo.</p>
                <p><strong>2.</strong> Escanea el QR. Al conectar, la sesión se guarda en este equipo (no se sube al repositorio).</p>
                <p><strong>3.</strong> Recomendado: un chip dedicado; no uses tu número personal (WhatsApp puede restringir números usados por automatizaciones).</p>
                <Button variant="secondary" size="sm" onClick={() => void load(true)}><RefreshCw className="mr-1 h-3.5 w-3.5" /> Actualizar QR</Button>
              </div>
            </div>
          )}

          {connected && (
            <Button variant="outline" size="sm" onClick={() => void unlink()} disabled={busy}>
              <Unlink className="mr-1 h-3.5 w-3.5" /> Desvincular
            </Button>
          )}
        </CardContent>
      </Card>

      {cfg && (
        <Card>
          <CardHeader>
            <CardTitle className="text-body">Configuración del canal</CardTitle>
            <CardDescription>Los números permitidos son los que pueden escribirle al agente (E.164 separados por coma).</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <label className="flex items-center gap-2 text-small text-fg-muted">
              <input type="checkbox" className="h-4 w-4" checked={cfg.enabled} onChange={(e) => setCfg({ ...cfg, enabled: e.target.checked })} />
              Canal WhatsApp activado
            </label>
            <label className="flex items-center gap-2 text-small text-fg-muted">
              <input type="checkbox" className="h-4 w-4" checked={cfg.autoReply} onChange={(e) => setCfg({ ...cfg, autoReply: e.target.checked })} />
              Responder mensajes con el agente de IA
            </label>
            <label className="flex items-center gap-2 text-small text-fg-muted">
              <input type="checkbox" className="h-4 w-4" checked={cfg.stockDetail} onChange={(e) => setCfg({ ...cfg, stockDetail: e.target.checked })} />
              Mostrar a clientes el conteo exacto de existencias
            </label>
            <div className="space-y-1">
              <Label>Modo</Label>
              <select className="h-10 w-full rounded-md border border-line bg-surface px-3 text-body text-fg" value={cfg.mode} onChange={(e) => setCfg({ ...cfg, mode: e.target.value as 'bot' | 'self-chat' })}>
                <option value="bot">Número dedicado (bot)</option>
                <option value="self-chat">Yo escribo a mi propio número</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label>Teléfonos permitidos</Label>
              <Input value={cfg.allowedPhones} onChange={(e) => setCfg({ ...cfg, allowedPhones: e.target.value })} placeholder="5215512345678, 5215587654321" />
            </div>
            <div className="sm:col-span-2">
              <Button onClick={() => void save()} disabled={saving}>{saving ? 'Guardando…' : 'Guardar configuración'}</Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-body">Avisos por WhatsApp</CardTitle>
          <CardDescription>Puedes escribir varios números separados por coma. Si queda vacío se usan los teléfonos permitidos. El aviso nunca bloquea el pedido ni el corte.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {([['order.created', 'Pedido creado'], ['shift.closed', 'Corte de turno']] as Array<[string, string]>).map(([ev, label]) => {
            const cur = rules[ev] ?? { active: false, target: '' };
            return (
              <div key={ev} className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-small text-fg-muted">
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    checked={cur.active}
                    onChange={(e) => setRules({ ...rules, [ev]: { ...cur, active: e.target.checked } })}
                  />
                  {label}
                </label>
                <Input
                  className="max-w-[360px]"
                  value={cur.target}
                  onChange={(e) => setRules({ ...rules, [ev]: { ...cur, target: e.target.value } })}
                  placeholder="5215512345678, 5215587654321"
                />
                <Button size="sm" variant="secondary" onClick={() => void saveRule(ev)}>Guardar</Button>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card>
 <CardHeader>
 <CardTitle className="text-body">Números vinculados a usuarios</CardTitle>
 <CardDescription>Los teléfonos de los usuarios se capturan ahora al crear o editar un usuario.</CardDescription>
 </CardHeader>
 <CardContent className="space-y-2 text-small text-fg-muted">
 <p>Para vincular o cambiar el WhatsApp de un usuario, ve a <strong>Usuarios → Editar usuario → Teléfono de WhatsApp</strong>. El rol del usuario define cómo responde el agente.</p>
 <div className="flex flex-wrap gap-2">
 {users.filter((u) => u.whatsappPhone).map((u) => (
 <Badge key={u.id} variant="secondary">{u.name || u.username}: <span className="ml-1 font-mono">{u.whatsappPhone}</span></Badge>
 ))}
 {users.filter((u) => u.whatsappPhone).length === 0 && <span className="text-fg-subtle">Ningún usuario tiene teléfono registrado.</span>}
 </div>
 </CardContent>
 </Card>

 <Card>
        <CardHeader>
          <CardTitle className="text-body">Enviar prueba</CardTitle>
          <CardDescription>Requiere WhatsApp conectado y el número en la lista de permitidos (o el propio número vinculado).</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1"><Label>Número destino</Label><Input value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="5215512345678" /></div>
          <div className="space-y-1 sm:col-span-2"><Label>Texto</Label><Input value={testText} onChange={(e) => setTestText(e.target.value)} /></div>
          <div className="sm:col-span-3">
            <Button onClick={() => void sendTest()} disabled={busy || !connected}>Enviar</Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
