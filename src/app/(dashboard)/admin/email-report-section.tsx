'use client';

// Sección "Reportes por correo" del panel de Administración.
// Configura SMTP (Gmail con App Password), destino, frecuencia y periodo;
// permite enviar una prueba al instante o de un rango específico.

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Mail, Send, Loader2, CalendarRange } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
 Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from '@/components/ui/select';

interface EmailCfg {
 enabled: boolean;
 to: string;
 smtpHost: string;
 smtpPort: number;
 smtpUser: string;
 smtpPass: string;
 freq: 'daily' | 'weekly' | 'hours';
 hours: number;
 weekday: number;
 sendTime: string;
 periodDays: number;
 lastSent: string | null;
 hasPassword: boolean;
 dueNow: boolean;
 orderEmailTo: string;
}

const WEEKDAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

export function EmailReportSection() {
 const [cfg, setCfg] = useState<EmailCfg | null>(null);
 const [loading, setLoading] = useState(true);
 const [saving, setSaving] = useState(false);
 const [sending, setSending] = useState<'test' | 'range' | null>(null);
 const [rangeFrom, setRangeFrom] = useState('');
 const [rangeTo, setRangeTo] = useState('');

 const load = useCallback(async () => {
 setLoading(true);
 try {
 const res = await fetch('/api/admin/email-reports');
 if (!res.ok) throw new Error();
 setCfg(await res.json());
 } catch {
 toast.error('Error al cargar configuración de correo');
 } finally {
 setLoading(false);
 }
 }, []);

 useEffect(() => { void load(); }, [load]);

 const save = async (patch: Partial<EmailCfg> & { smtpPass?: string }) => {
 setSaving(true);
 try {
 const res = await fetch('/api/admin/email-reports', {
 method: 'PUT',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify(patch),
 });
 if (!res.ok) {
 const d = await res.json().catch(() => ({}));
 toast.error(d.error || 'Error al guardar');
 return false;
 }
 await load();
 return true;
 } catch {
 toast.error('Error al guardar');
 return false;
 } finally {
 setSaving(false);
 }
 };

 const sendNow = async (action: 'test' | 'range') => {
 if (action === 'range' && (!rangeFrom || !rangeTo)) {
 toast.error('Elige las fechas del rango a enviar');
 return;
 }
 setSending(action);
 try {
 const res = await fetch('/api/admin/email-reports', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify(action === 'range'
 ? { action: 'test-range', from: rangeFrom, to: rangeTo }
 : { action: 'test' }),
 });
 const d = await res.json().catch(() => ({}));
 if (!res.ok) {
 toast.error(d.error || 'Error al enviar');
 return;
 }
 toast.success(d.sent === 0
 ? (d.message || 'No hubo cortes en ese periodo')
 : 'Correo enviado — revisa tu bandeja');
 } catch {
 toast.error('Error de conexión al enviar');
 } finally {
 setSending(null);
 }
 };

 if (loading || !cfg) {
 return <div className="space-y-3 py-2">
 <div className="h-10 w-full animate-pulse rounded-md bg-surface-3" />
 <div className="h-4 w-2/3 animate-pulse rounded bg-surface-3" />
 </div>;
 }

 return (
 <div className="space-y-4">
 <div className="flex items-center justify-between gap-4">
 <div className="space-y-0.5">
 <p className="text-body font-medium text-fg">
 {cfg.enabled ? 'Activado' : 'Desactivado'}
 {cfg.enabled && cfg.dueNow && (
 <span className="ml-2 text-xs text-warn-700">— pendiente de enviar</span>
 )}
 </p>
 <p className="text-small text-fg-muted">
 {cfg.lastSent
 ? `Último envío: ${new Date(cfg.lastSent).toLocaleString('es-MX')}`
 : 'Nunca se ha enviado'}
 </p>
 </div>
 <Switch
 checked={cfg.enabled}
 onCheckedChange={(checked) => save({ enabled: checked })}
 disabled={saving}
 aria-label="Activar o desactivar reportes por correo"
 />
 </div>

 <div className="grid gap-3 sm:grid-cols-2">
 <div className="space-y-1.5">
 <Label htmlFor="email-to">Enviar a</Label>
 <Input
 id="email-to"
 type="email"
 placeholder="tucorreo@gmail.com"
 value={cfg.to}
 onChange={(e) => setCfg({ ...cfg, to: e.target.value })}
 onBlur={() => cfg.to !== cfg.to && save({ to: cfg.to })}
 />
 <p className="text-caption text-fg-subtle">Varios correos separados por coma</p>
 </div>
 <div className="space-y-1.5">
 <Label htmlFor="order-email-to">Correo para pedidos (registro automático)</Label>
 <Input
 id="order-email-to"
 type="email"
 placeholder="pedidos@tunegocio.com"
 value={cfg.orderEmailTo}
 onChange={(e) => setCfg({ ...cfg, orderEmailTo: e.target.value })}
 onBlur={() => save({ orderEmailTo: cfg.orderEmailTo })}
 />
 <p className="text-caption text-fg-subtle">Cada pedido se envía aquí con imagen y CSV adjuntos</p>
 </div>
 <div className="space-y-1.5">
 <Label htmlFor="email-period">Periodo que cubre el reporte</Label>
 <Select value={String(cfg.periodDays)} onValueChange={(v) => save({ periodDays: parseInt(v) })}>
 <SelectTrigger id="email-period" className="w-full">
 <SelectValue />
 </SelectTrigger>
 <SelectContent>
 <SelectItem value="1">Últimas 24 horas</SelectItem>
 <SelectItem value="7">Últimos 7 días</SelectItem>
 <SelectItem value="15">Últimos 15 días</SelectItem>
 <SelectItem value="30">Últimos 30 días</SelectItem>
 </SelectContent>
 </Select>
 </div>
 </div>

 <div className="grid gap-3 sm:grid-cols-2">
 <div className="space-y-1.5">
 <Label>Con qué frecuencia</Label>
 <Select value={cfg.freq} onValueChange={(v) => save({ freq: v as EmailCfg['freq'] })}>
 <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
 <SelectContent>
 <SelectItem value="daily">Todos los días a una hora fija</SelectItem>
 <SelectItem value="weekly">Una vez por semana</SelectItem>
 <SelectItem value="hours">Cada cierto número de horas</SelectItem>
 </SelectContent>
 </Select>
 </div>
 {cfg.freq === 'hours' ? (
 <div className="space-y-1.5">
 <Label htmlFor="email-hours">Cada cuántas horas</Label>
 <Input
 id="email-hours"
 type="number"
 min="1"
 max="72"
 value={cfg.hours}
 onChange={(e) => setCfg({ ...cfg, hours: parseInt(e.target.value) || 12 })}
 onBlur={() => save({ hours: cfg.hours })}
 />
 </div>
 ) : (
 <div className="space-y-1.5">
 <Label htmlFor="email-time">{cfg.freq === 'weekly' ? 'Día y hora' : 'Hora del envío'}</Label>
 {cfg.freq === 'weekly' ? (
 <div className="flex gap-2">
 <Select value={String(cfg.weekday)} onValueChange={(v) => save({ weekday: parseInt(v) })}>
 <SelectTrigger className="flex-1"><SelectValue /></SelectTrigger>
 <SelectContent>
 {WEEKDAYS.map((d, i) => (
 <SelectItem key={d} value={String(i)}>{d}</SelectItem>
 ))}
 </SelectContent>
 </Select>
 <Input
 type="time"
 className="w-28"
 value={cfg.sendTime}
 onChange={(e) => setCfg({ ...cfg, sendTime: e.target.value })}
 onBlur={() => save({ sendTime: cfg.sendTime })}
 />
 </div>
 ) : (
 <Input
 id="email-time"
 type="time"
 value={cfg.sendTime}
 onChange={(e) => setCfg({ ...cfg, sendTime: e.target.value })}
 onBlur={() => save({ sendTime: cfg.sendTime })}
 />
 )}
 </div>
 )}
 </div>

 <div className="rounded-lg border border-line bg-surface-3/40 p-3 space-y-3">
 <p className="text-small font-medium text-fg flex items-center gap-2">
 <Mail className="h-4 w-4" /> Cuenta que envía (Gmail + contraseña de aplicación)
 </p>
 <div className="grid gap-3 sm:grid-cols-2">
 <div className="space-y-1.5">
 <Label htmlFor="smtp-user">Correo que envía</Label>
 <Input
 id="smtp-user"
 type="email"
 placeholder="mitienda@gmail.com"
 value={cfg.smtpUser}
 onChange={(e) => setCfg({ ...cfg, smtpUser: e.target.value })}
 onBlur={() => cfg.smtpUser && save({ smtpUser: cfg.smtpUser })}
 />
 </div>
 <div className="space-y-1.5">
 <Label htmlFor="smtp-pass">Contraseña de aplicación {cfg.hasPassword && <span className="text-ok-700">(guardada )</span>}</Label>
 <Input
 id="smtp-pass"
 type="password"
 placeholder={cfg.hasPassword ? '••••••••' : '16 caracteres'}
 value={cfg.smtpPass === '••••••••' ? '' : cfg.smtpPass}
 onChange={(e) => setCfg({ ...cfg, smtpPass: e.target.value })}
 onBlur={() => cfg.smtpPass && cfg.smtpPass !== '••••••••' && save({ smtpPass: cfg.smtpPass })}
 />
 </div>
 </div>
 <p className="text-caption text-fg-subtle">
 Gmail → mi cuenta → Seguridad → verificación en 2 pasos → Contraseñas de aplicación.
 Servidor <code>{cfg.smtpHost}</code> puerto <code>{cfg.smtpPort}</code> (correcto para Gmail).
 </p>
 </div>

 <div className="flex flex-wrap items-center gap-2">
 <Button
 onClick={() => save({ to: cfg.to, smtpUser: cfg.smtpUser, smtpPass: cfg.smtpPass !== '••••••••' ? cfg.smtpPass : undefined })}
 disabled={saving}
 className="bg-primary hover:bg-primary/90 text-primary-foreground"
 >
 {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Guardar cambios
 </Button>
 <Button variant="outline" onClick={() => sendNow('test')} disabled={sending !== null} className="border-line-strong">
 {sending === 'test' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
 Enviar reporte del periodo ahora
 </Button>
 </div>

 <div className="rounded-lg border border-line p-3 space-y-2">
 <p className="text-small font-medium text-fg flex items-center gap-2">
 <CalendarRange className="h-4 w-4" /> Enviar un rango específico
 </p>
 <div className="flex flex-wrap items-center gap-2">
 <Input type="date" className="w-40" value={rangeFrom} onChange={(e) => setRangeFrom(e.target.value)} />
 <span className="text-fg-subtle">a</span>
 <Input type="date" className="w-40" value={rangeTo} onChange={(e) => setRangeTo(e.target.value)} />
 <Button variant="outline" size="sm" onClick={() => sendNow('range')} disabled={sending !== null} className="border-line-strong">
 {sending === 'range' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
 Enviar rango
 </Button>
 </div>
 </div>
 </div>
 );
}
