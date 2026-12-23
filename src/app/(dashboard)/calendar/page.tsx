'use client';

// Calendario compartido del negocio: tareas y recordatorios entre usuarios
// + eventos de frecuencia de proveedores (días de visita estimados).
// Vista tipo Slack: cuadrícula de mes + panel del día seleccionado.

import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import {
 ChevronLeft, ChevronRight, Plus, Trash2, CheckCircle2, Circle, Truck, Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useSession } from 'next-auth/react';
import {
  baseOccurrences, applyOverrides, addDaysKey, dayNumber,
  type VisitKind, type VisitOverrideInput,
} from '@/lib/supplier-visits';

interface CalEvent {
 id: number;
 title: string;
 description: string;
 date: string;
 type: 'task' | 'reminder';
 done: boolean;
 createdById: number;
 createdBy: { id: number; name: string };
 assignedToId: number | null;
 assignedTo?: { id: number; name: string } | null;
 supplierId: number | null;
 supplier?: { id: number; name: string } | null;
 isVirtual?: boolean; // generado por frecuencia de proveedor (no está en la BD)
 /** Clave estable para React (los virtuales no tienen id de BD). */
 key?: string;
 visitKind?: VisitKind;
 overrideId?: number | null;
 originalDate?: string;
 movedTo?: string | null;
}

interface SupplierFreq {
 id: number;
 name: string;
 frequencyType: string;
 frequencyDays: number | null;
 frequencyDates: string | null;
 frequencyNote: string | null;
 frequencyAnchorDate: string | null;
}

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const MONTHS = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];

function dateKey(d: Date) {
 return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Expande las frecuencias de proveedores a fechas concretas del mes mostrado,
// aplicando la fecha de inicio y los ajustes puntuales (movida/cancelada).
function supplierEventsForMonth(
 suppliers: SupplierFreq[],
 overrides: VisitOverrideInput[],
 year: number,
 month: number,
): CalEvent[] {
 const out: CalEvent[] = [];
 const mm = String(month + 1).padStart(2, '0');
 const daysInMonth = new Date(year, month + 1, 0).getDate();
 const from = `${year}-${mm}-01`;
 const to = `${year}-${mm}-${String(daysInMonth).padStart(2, '0')}`;

 for (const sup of suppliers) {
 if (!sup.frequencyType || sup.frequencyType === 'none') continue;
 if (sup.frequencyType === 'unsure') continue; // solo nota, sin fechas
 if (sup.frequencyType !== 'days' && sup.frequencyType !== 'dates') continue;

 const base = baseOccurrences(sup, from, to);
 const mine = overrides.filter((o) => o.supplierId === sup.id);
 if (base.length === 0 && mine.length === 0) continue;

 for (const occ of applyOverrides(sup, base, mine, from, to)) {
 out.push({
 id: -(sup.id * 1000000 + dayNumber(occ.date)),
 key: occ.key,
 title: occ.kind === 'cancelled' ? `Cancelada: ${sup.name}` : `Día de ${sup.name}`,
 description:
 occ.kind === 'moved'
 ? `Movida desde el ${occ.originalDate.split('-').reverse().join('/')}`
 : occ.kind === 'moved-out'
 ? `Movida al ${(occ.movedTo || '').split('-').reverse().join('/')}`
 : occ.kind === 'cancelled'
 ? 'Visita cancelada (la frecuencia sigue igual)'
 : sup.frequencyNote || 'Visita/pedido según su frecuencia',
 date: occ.date,
 type: 'reminder',
 done: false,
 createdById: 0,
 createdBy: { id: 0, name: 'Sistema' },
 assignedToId: null,
 supplierId: sup.id,
 supplier: { id: sup.id, name: sup.name },
 isVirtual: true,
 visitKind: occ.kind,
 overrideId: occ.overrideId,
 originalDate: occ.originalDate,
 movedTo: occ.movedTo ?? null,
 });
 }
 }
 return out.sort((a, b) => a.date.localeCompare(b.date));
}

export default function CalendarPage() {
 const { data: session } = useSession();
 const [cursor, setCursor] = useState(() => new Date());
 const [events, setEvents] = useState<CalEvent[]>([]);
 const [suppliers, setSuppliers] = useState<SupplierFreq[]>([]);
 const [overrides, setOverrides] = useState<VisitOverrideInput[]>([]);
 const [users, setUsers] = useState<{ id: number; name: string }[]>([]);
 const [selected, setSelected] = useState<string>(() => dateKey(new Date()));
 const [loading, setLoading] = useState(true);
 const [formOpen, setFormOpen] = useState(false);
 const [form, setForm] = useState({ title: '', description: '', type: 'reminder', assignedToId: '', recurrenceKind: 'none', recurrenceInterval: '7' });
 const [saving, setSaving] = useState(false);
 const [moveTarget, setMoveTarget] = useState<{ ev: CalEvent; date: string } | null>(null);
 const [visitBusy, setVisitBusy] = useState(false);

 const year = cursor.getFullYear();
 const month = cursor.getMonth();

 const load = useCallback(async () => {
 setLoading(true);
 try {
 const from = new Date(year, month, 1).toISOString();
 const to = new Date(year, month + 1, 0, 23, 59, 59).toISOString();
 const [evRes, supRes, usRes, ovRes] = await Promise.all([
 fetch(`/api/calendar?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { cache: 'no-store' }),
 fetch('/api/suppliers?limit=200', { cache: 'no-store' }),
 fetch('/api/users', { cache: 'no-store' }),
 fetch(`/api/supplier-visits?from=${from.slice(0, 10)}&to=${to.slice(0, 10)}`, { cache: 'no-store' }),
 ]);
 if (evRes.ok) {
 const d = await evRes.json();
 setEvents(d.events || []);
 }
 if (supRes.ok) {
 const d = await supRes.json();
 setSuppliers(d.suppliers || d || []);
 }
 if (usRes.ok) {
 const d = await usRes.json();
 setUsers(d.users || d || []);
 }
 if (ovRes.ok) {
 const d = await ovRes.json();
 setOverrides(d.overrides || []);
 }
 } catch {
 toast.error('Error al cargar el calendario');
 } finally {
 setLoading(false);
 }
 }, [year, month]);

 useEffect(() => { void load(); }, [load]);

 const virtual = useMemo(
 () => supplierEventsForMonth(suppliers, overrides, year, month),
 [suppliers, overrides, year, month]
 );

 // Índices de la cuadrícula (lunes primero)
 const grid = useMemo(() => {
 const first = new Date(year, month, 1);
 const startOffset = (first.getDay() + 6) % 7; // lunes=0
 const daysInMonth = new Date(year, month + 1, 0).getDate();
 const cells: (number | null)[] = [];
 for (let i = 0; i < startOffset; i++) cells.push(null);
 for (let d = 1; d <= daysInMonth; d++) cells.push(d);
 while (cells.length % 7 !== 0) cells.push(null);
 return cells;
 }, [year, month]);

 const eventsByDay = useMemo(() => {
 const map = new Map<string, CalEvent[]>();
 for (const ev of [...events, ...virtual]) {
 const k = (ev.date || '').slice(0, 10);
 if (!k) continue;
 if (!map.has(k)) map.set(k, []);
 map.get(k)!.push(ev);
 }
 return map;
 }, [events, virtual]);

 const selectedEvents = eventsByDay.get(selected) || [];

 const createEvent = async () => {
 if (!form.title.trim()) { toast.error('Escribe un título'); return; }
 setSaving(true);
 try {
 const [y, m, d] = selected.split('-').map(Number);
 const date = new Date(y, m - 1, d, 9, 0, 0).toISOString();
 const res = await fetch('/api/calendar', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({
 title: form.title,
 description: form.description,
 type: form.type,
 date,
 assignedToId: form.assignedToId ? Number(form.assignedToId) : null,
 recurrenceKind: form.recurrenceKind,
 recurrenceInterval: form.recurrenceKind === 'interval' ? Number(form.recurrenceInterval) : null,
 }),
 });
 const data = await res.json();
 if (!res.ok) { toast.error(data.error || 'Error al crear'); return; }
 toast.success(form.recurrenceKind === 'none' ? 'Evento creado' : 'Evento recurrente creado');
 setForm({ title: '', description: '', type: 'reminder', assignedToId: '', recurrenceKind: 'none', recurrenceInterval: '7' });
 setFormOpen(false);
 void load();
 } finally {
 setSaving(false);
 }
 };

 const toggleDone = async (ev: CalEvent) => {
 try {
 const res = await fetch(`/api/calendar?id=${ev.id}`, {
 method: 'PATCH',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ done: !ev.done }),
 });
 if (!res.ok) { toast.error('No se pudo actualizar'); return; }
 void load();
 } catch { toast.error('Error de conexión'); }
 };

 const deleteEvent = async (ev: CalEvent) => {
 try {
 const res = await fetch(`/api/calendar?id=${ev.id}`, { method: 'DELETE' });
 const d = await res.json().catch(() => ({}));
 if (!res.ok) { toast.error(d.error || 'No se pudo eliminar'); return; }
 toast.success('Evento eliminado');
 void load();
 } catch { toast.error('Error de conexión'); }
 };

 const selectedDate = new Date(`${selected}T12:00:00`);

 // --- Ajustes de visitas de proveedor (la frecuencia base no se toca) ---
 const saveVisit = async (ev: CalEvent, kind: 'moved' | 'cancelled', dateKeyValue?: string) => {
 if (!ev.supplierId || !ev.originalDate) return;
 setVisitBusy(true);
 try {
 const res = await fetch('/api/supplier-visits', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({
 supplierId: ev.supplierId,
 originalDate: ev.originalDate,
 newDate: kind === 'cancelled' ? null : dateKeyValue,
 kind,
 }),
 });
 const d = await res.json().catch(() => ({}));
 if (!res.ok) { toast.error(d.error || 'No se pudo ajustar la visita'); return; }
 toast.success(
 kind === 'cancelled'
 ? 'Visita cancelada'
 : `Visita movida al ${(dateKeyValue || '').split('-').reverse().join('/')}`,
 );
 setMoveTarget(null);
 void load();
 } catch {
 toast.error('Error de conexión');
 } finally {
 setVisitBusy(false);
 }
 };

 const restoreVisit = async (ev: CalEvent) => {
 if (!ev.overrideId) return;
 setVisitBusy(true);
 try {
 const res = await fetch(`/api/supplier-visits?id=${ev.overrideId}`, { method: 'DELETE' });
 const d = await res.json().catch(() => ({}));
 if (!res.ok) { toast.error(d.error || 'No se pudo restaurar'); return; }
 toast.success('Visita restaurada a su frecuencia');
 void load();
 } catch {
 toast.error('Error de conexión');
 } finally {
 setVisitBusy(false);
 }
 };

 const visitLabel = (k?: VisitKind) =>
 k === 'moved' ? 'Movida' : k === 'cancelled' ? 'Cancelada' : k === 'extra' ? 'Extra' : k === 'moved-out' ? 'Movida fuera del mes' : '';

 return (
 <div className="mx-auto max-w-6xl space-y-4">
 <div className="flex flex-wrap items-center justify-between gap-3">
 <div>
 <h1 className="text-h1 font-semibold tracking-tight text-fg">Calendario</h1>
 <p className="mt-1 text-body text-fg-muted">Tareas y recordatorios de todos · días de proveedor</p>
 </div>
 <div className="flex items-center gap-2">
 <Button variant="outline" size="icon" onClick={() => setCursor(new Date(year, month - 1, 1))} title="Mes anterior" aria-label="Mes anterior">
 <ChevronLeft className="h-4 w-4" />
 </Button>
 <Button variant="outline" onClick={() => setCursor(new Date())} className="text-sm">
 Hoy
 </Button>
 <Button variant="outline" size="icon" onClick={() => setCursor(new Date(year, month + 1, 1))} title="Mes siguiente" aria-label="Mes siguiente">
 <ChevronRight className="h-4 w-4" />
 </Button>
 <Button onClick={() => setFormOpen((v) => !v)} className="gap-2">
 <Plus className="h-4 w-4" /> Agregar evento
 </Button>
 </div>
 </div>

 {formOpen && (
 <Card>
 <CardContent className="grid gap-3 sm:grid-cols-2 pt-4">
 <div className="space-y-1.5 sm:col-span-2">
 <Label htmlFor="ev-title">Título</Label>
 <Input id="ev-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Ej. Inventario de refrescos" />
 </div>
 <div className="space-y-1.5">
 <Label htmlFor="ev-date">Día</Label>
 <Input id="ev-date" type="date" value={selected} onChange={(e) => setSelected(e.target.value)} />
 </div>
 <div className="space-y-1.5">
 <Label htmlFor="ev-type">Tipo</Label>
 <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v })}>
 <SelectTrigger id="ev-type" className="w-full"><SelectValue /></SelectTrigger>
 <SelectContent>
 <SelectItem value="reminder">Recordatorio</SelectItem>
 <SelectItem value="task">Tarea (con responsable)</SelectItem>
 </SelectContent>
 </Select>
 </div>
 <div className="space-y-1.5">
 <Label htmlFor="ev-assign">Asignar a</Label>
 <Select value={form.assignedToId || 'none'} onValueChange={(v) => setForm({ ...form, assignedToId: v === 'none' ? '' : v })}>
 <SelectTrigger id="ev-assign" className="w-full"><SelectValue /></SelectTrigger>
 <SelectContent>
 <SelectItem value="none">Nadie (para todos)</SelectItem>
 {users.map((u) => (
 <SelectItem key={u.id} value={String(u.id)}>{u.name || `#${u.id}`}</SelectItem>
 ))}
 </SelectContent>
 </Select>
 </div>
 <div className="space-y-1.5 sm:col-span-2">
 <Label htmlFor="ev-desc">Descripción</Label>
 <Input id="ev-desc" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Detalles (opcional)" />
 </div>
 <div className="space-y-1.5">
 <Label htmlFor="ev-recur">Repetición</Label>
 <select
 id="ev-recur"
 className="h-10 w-full rounded-md border border-line bg-surface px-3 text-body text-fg"
 value={form.recurrenceKind}
 onChange={(e) => setForm({ ...form, recurrenceKind: e.target.value })}
 >
 <option value="none">No se repite</option>
 <option value="daily">Cada día</option>
 <option value="weekly">Cada semana (mismo día)</option>
 <option value="monthly">Cada mes (mismo día)</option>
 <option value="yearly">Cada año</option>
 <option value="interval">Cada N días</option>
 </select>
 </div>
 {form.recurrenceKind === 'interval' && (
 <div className="space-y-1.5">
 <Label htmlFor="ev-interval">Cada cuántos días</Label>
 <Input id="ev-interval" type="number" min={1} value={form.recurrenceInterval} onChange={(e) => setForm({ ...form, recurrenceInterval: e.target.value })} />
 </div>
 )}
 <div className="flex items-center gap-2 sm:col-span-2">
 <Button onClick={createEvent} disabled={saving}>{saving ? 'Guardando…' : 'Crear evento'}</Button>
 <Button variant="outline" onClick={() => setFormOpen(false)}>Cancelar</Button>
 </div>
 </CardContent>
 </Card>
 )}

 <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
 {/* Cuadrícula del mes */}
 <Card>
 <CardHeader>
 <CardTitle className="text-lg text-fg">{MONTHS[month]} {year}</CardTitle>
 </CardHeader>
 <CardContent>
 <div className="mb-1 grid grid-cols-7 gap-1 text-center text-caption font-semibold uppercase tracking-wider text-fg-subtle">
 {WEEKDAYS.map((d) => <div key={d}>{d}</div>)}
 </div>
 <div className="grid grid-cols-7 gap-1">
 {grid.map((day, idx) => {
 if (!day) return <div key={`empty-${idx}`} className="min-h-16 rounded-md bg-surface-3/40" />;
 const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
 const dayEvents = eventsByDay.get(key) || [];
 const isToday = key === dateKey(new Date());
 const isSel = key === selected;
 return (
 <button
 key={key}
 type="button"
 onClick={() => setSelected(key)}
 className={cn(
 'min-h-16 rounded-md border p-1 text-left align-top transition-colors',
 isSel ? 'border-primary bg-primary/10' : 'border-line bg-surface hover:bg-surface-3',
 )}
 >
 <span className={cn(
 'text-xs font-semibold',
 isToday ? 'inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground' : 'text-fg'
 )}>
 {day}
 </span>
 <div className="mt-0.5 space-y-0.5">
 {dayEvents.slice(0, 2).map((ev) => (
 <div
 key={ev.key || ev.id}
 className={cn(
 'truncate rounded px-1 py-0.5 text-caption font-medium',
 ev.visitKind === 'cancelled'
 ? 'bg-danger-50 text-danger-700 line-through'
 : ev.visitKind === 'moved' || ev.visitKind === 'extra'
 ? 'bg-info-50 text-info-700'
 : ev.visitKind === 'moved-out'
 ? 'bg-surface-3 text-fg-muted'
 : ev.isVirtual
 ? 'bg-warn-100 text-warn-800'
 : ev.type === 'task'
 ? 'bg-info-50 text-info-700'
 : 'bg-ok-50 text-ok-700',
 ev.done && 'line-through opacity-60'
 )}
 >
 {ev.title}
 </div>
 ))}
 {dayEvents.length > 2 && (
 <div className="px-1 text-caption text-fg-subtle">+{dayEvents.length - 2} más</div>
 )}
 </div>
 </button>
 );
 })}
 </div>
 </CardContent>
 </Card>

 {/* Panel del día (estilo Slack: los "mensajes" del día) */}
 <Card className="self-start">
 <CardHeader>
 <CardTitle className="text-base text-fg">
 {selectedDate.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' })}
 </CardTitle>
 </CardHeader>
 <CardContent className="space-y-2">
 {loading ? (
 <p className="text-sm text-fg-subtle">Cargando…</p>
 ) : selectedEvents.length === 0 ? (
 <p className="text-sm text-fg-subtle">Sin eventos este día.</p>
 ) : (
 selectedEvents.map((ev) => (
 <div
 key={ev.key || ev.id}
 className={cn(
 'rounded-lg border p-2.5 text-sm',
 ev.visitKind === 'cancelled'
 ? 'border-danger-200 bg-danger-50'
 : ev.isVirtual
 ? 'border-warn-200 bg-warn-50'
 : 'border-line bg-surface',
 ev.done && 'opacity-60'
 )}
 >
 <div className="flex items-start justify-between gap-2">
 <div className="min-w-0">
 <p className={cn('font-medium text-fg', (ev.done || ev.visitKind === 'cancelled') && 'line-through')}>{ev.title}</p>
 {ev.description && <p className="mt-0.5 text-xs text-fg-muted">{ev.description}</p>}
 <div className="mt-1 flex flex-wrap items-center gap-1.5 text-caption text-fg-subtle">
 {ev.isVirtual ? (
 <span className="inline-flex items-center gap-1"><Truck className="h-3 w-3" /> Proveedor</span>
 ) : (
 <>
 <span className="inline-flex items-center gap-1"><Users className="h-3 w-3" /> {ev.createdBy?.name || '—'}</span>
 {ev.assignedTo && (
 <span>→ asignado a {ev.assignedTo.name}</span>
 )}
 </>
 )}
 {ev.supplier && !ev.isVirtual && (
 <span className="inline-flex items-center gap-1"><Truck className="h-3 w-3" /> {ev.supplier.name}</span>
 )}
 {ev.isVirtual && ev.visitKind && ev.visitKind !== 'base' && (
 <span className="rounded bg-surface-3 px-1.5 py-0.5 font-medium text-fg-muted">{visitLabel(ev.visitKind)}</span>
 )}
 </div>
 </div>
 {!ev.isVirtual && (
 <div className="flex flex-shrink-0 items-center gap-1">
 <button
 type="button"
 onClick={() => toggleDone(ev)}
 title={ev.done ? 'Marcar como pendiente' : 'Marcar como hecho'}
 className="rounded p-1 text-fg-subtle hover:bg-surface-3 hover:text-ok-600"
 >
 {ev.done ? <CheckCircle2 className="h-4 w-4 text-ok-600" /> : <Circle className="h-4 w-4" />}
 </button>
 {(ev.createdById === Number(session?.user?.id) || session?.user?.role === 'ADMIN') && (
 <button
 type="button"
 onClick={() => deleteEvent(ev)}
 title="Eliminar"
 className="rounded p-1 text-fg-subtle hover:bg-surface-3 hover:text-danger-600"
 >
 <Trash2 className="h-4 w-4" />
 </button>
 )}
 </div>
 )}
 </div>

 {ev.isVirtual && (
 <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-line/70 pt-2">
 {ev.visitKind === 'cancelled' ? (
 <Button size="sm" variant="outline" disabled={visitBusy} onClick={() => restoreVisit(ev)}>
 Restaurar visita
 </Button>
 ) : (
 <>
 <Button
 size="sm"
 variant="outline"
 disabled={visitBusy}
 onClick={() => saveVisit(ev, 'moved', addDaysKey(ev.date, -1))}
 title="Adelantar un día"
 >
 −1 día
 </Button>
 <Button
 size="sm"
 variant="outline"
 disabled={visitBusy}
 onClick={() => saveVisit(ev, 'moved', addDaysKey(ev.date, 1))}
 title="Atrasar un día"
 >
 +1 día
 </Button>
 <Button size="sm" variant="outline" disabled={visitBusy} onClick={() => setMoveTarget({ ev, date: ev.date })}>
 Mover a…
 </Button>
 <Button size="sm" variant="ghost" disabled={visitBusy} onClick={() => saveVisit(ev, 'cancelled')}>
 Cancelar
 </Button>
 {ev.overrideId && (
 <Button size="sm" variant="ghost" disabled={visitBusy} onClick={() => restoreVisit(ev)}>
 Restaurar
 </Button>
 )}
 </>
 )}
 </div>
 )}
 </div>
 ))
 )}
 </CardContent>
 </Card>
 </div>

 <Dialog open={!!moveTarget} onOpenChange={(o) => { if (!o) setMoveTarget(null); }}>
 <DialogContent>
 <DialogHeader>
 <DialogTitle>Mover visita</DialogTitle>
 <DialogDescription>
 {moveTarget?.ev.supplier?.name} · visita del{' '}
 {(moveTarget?.ev.originalDate || '').split('-').reverse().join('/')}. La frecuencia base no cambia.
 </DialogDescription>
 </DialogHeader>
 <div className="space-y-2 py-2">
 <Label htmlFor="move-visit-date">Nueva fecha</Label>
 <Input
 id="move-visit-date"
 type="date"
 value={moveTarget?.date || ''}
 onChange={(e) => setMoveTarget((m) => (m ? { ...m, date: e.target.value } : m))}
 />
 <p className="text-xs text-fg-muted">Se puede adelantar o atrasar los días que haga falta.</p>
 </div>
 <DialogFooter>
 <Button variant="secondary" onClick={() => setMoveTarget(null)}>Cancelar</Button>
 <Button
 disabled={visitBusy || !moveTarget?.date}
 onClick={() => { if (moveTarget) void saveVisit(moveTarget.ev, 'moved', moveTarget.date); }}
 >
 Mover visita
 </Button>
 </DialogFooter>
 </DialogContent>
 </Dialog>
 </div>
 );
}
