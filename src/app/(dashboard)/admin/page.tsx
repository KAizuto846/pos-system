'use client';

// Administración — panel central de configuración (solo ADMIN).
// Reúne ajustes que viven en AppSetting y no tienen hogar en otras ventanas.
// Hoy: horas entre aperturas de caja (puerta obligatoria v0.8.5).
// Futuro: más ajustes del sistema pueden agregarse aquí como tarjetas.

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Hourglass, Save, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import {
 Card,
 CardHeader,
 CardTitle,
 CardDescription,
 CardContent,
} from '@/components/ui/card';

interface CashOpeningState {
 required: boolean;
 hours: number;
 lastCashOpening: string | null;
}

function formatLastOpening(iso: string | null): string {
 if (!iso) return 'Nunca ha registrado apertura';
 try {
 const d = new Date(iso);
 return d.toLocaleString('es-MX', {
 day: '2-digit',
 month: 'short',
 year: 'numeric',
 hour: '2-digit',
 minute: '2-digit',
 });
 } catch {
 return iso ?? '';
 }
}

export default function AdminPage() {
 const [loading, setLoading] = useState(true);
 const [saving, setSaving] = useState(false);
 const [hours, setHours] = useState<string>('');
 const [savedHours, setSavedHours] = useState<number | null>(null);
 const [lastOpening, setLastOpening] = useState<string | null>(null);
 const [required, setRequired] = useState(false);

 const load = useCallback(async () => {
 setLoading(true);
 try {
 // GET /api/cash-opening responde { required, hours, lastCashOpening }
 // para el usuario en sesión (aquí: el propio admin).
 const res = await fetch('/api/cash-opening');
 if (!res.ok) throw new Error();
 const data: CashOpeningState = await res.json();
 setHours(String(data.hours));
 setSavedHours(data.hours);
 setLastOpening(data.lastCashOpening);
 setRequired(data.required);
 } catch {
 toast.error('Error al cargar la configuración');
 } finally {
 setLoading(false);
 }
 }, []);

 useEffect(() => {
 load();
 }, [load]);

 const handleSave = async (e: React.FormEvent) => {
 e.preventDefault();
 const parsed = Number(hours);
 if (!Number.isFinite(parsed) || parsed < 1 || parsed > 720) {
 toast.error('Las horas deben estar entre 1 y 720');
 return;
 }
 setSaving(true);
 try {
 const res = await fetch('/api/cash-opening', {
 method: 'PUT',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ hours: parsed }),
 });
 const data = await res.json().catch(() => ({}));
 if (!res.ok) {
 toast.error(data.error || 'Error al guardar');
 return;
 }
 setSavedHours(parsed);
 toast.success(`Frecuencia guardada: cada ${parsed} h`);
 } catch {
 toast.error('Error al guardar');
 } finally {
 setSaving(false);
 }
 };

 const dirty = savedHours !== null && Number(hours) !== savedHours;

 return (
 <div className="mx-auto max-w-3xl space-y-6">
 <div>
 <h1 className="text-2xl font-bold text-fg">Administración</h1>
 <p className="mt-1 text-sm text-fg-muted">
 Configuración del sistema. Los cambios se aplican de inmediato a todos los usuarios.
 </p>
 </div>

 {/* ── Apertura de caja ── */}
 <Card>
 <CardHeader>
 <CardTitle className="flex items-center gap-2 text-lg text-fg">
 <Hourglass className="h-5 w-5 text-primary" />
 Inicio de caja obligatorio
 </CardTitle>
 <CardDescription>
 Cada cuántas horas se les exige a los usuarios registrar la apertura de caja
 antes de usar el sistema.
 </CardDescription>
 </CardHeader>
 <CardContent>
 {loading ? (
 <div className="space-y-3">
 <Skeleton className="h-10 w-full" />
 <Skeleton className="h-4 w-2/3" />
 </div>
 ) : (
 <form onSubmit={handleSave} className="space-y-4">
 <div className="flex flex-wrap items-end gap-4">
 <div className="w-32 space-y-2">
 <Label htmlFor="cash-hours">Horas</Label>
 <Input
 id="cash-hours"
 type="number"
 min={1}
 max={720}
 step={1}
 value={hours}
 onChange={(e) => setHours(e.target.value)}
 inputMode="numeric"
 />
 </div>
 <Button type="submit" disabled={saving || !dirty} className="gap-2">
 <Save className="h-4 w-4" />
 {saving ? 'Guardando…' : 'Guardar'}
 </Button>
 {dirty && (
 <Badge variant="outline" className="text-warn-300 ring-warn-500/25">
 Sin guardar
 </Badge>
 )}
 </div>

 <div className="flex items-start gap-2 rounded-lg border border-line bg-surface-2/60 p-3 text-xs text-fg-muted">
 <Info className="mt-0.5 h-4 w-4 shrink-0 text-info-400" />
 <div className="space-y-1">
 <p>
 Valor actual: <span className="font-semibold text-fg">cada {savedHours} h</span>{' '}
 · Rango permitido: 1–720 h.
 </p>
 <p>
 Tu última apertura:{' '}
 <span className="font-medium text-fg">{formatLastOpening(lastOpening)}</span>
 {required && (
 <span className="ml-2 text-danger-400">
 (te toca registrar apertura)
 </span>
 )}
 </p>
 <p className="text-fg-subtle">
 Al pasar ese tiempo sin abrir caja, el sistema bloquea la pantalla con el
 modal de apertura hasta que se registre el dinero inicial.
 </p>
 </div>
 </div>
 </form>
 )}
 </CardContent>
 </Card>
 </div>
 );
}
