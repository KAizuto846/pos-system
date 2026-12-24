'use client';

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DASHBOARD_WIDGETS } from '@/lib/dashboard-widgets';

interface WidgetDef { id: string; label: string; description: string }

export default function DashboardWidgetsSection() {
 const [widgets, setWidgets] = useState<string[]>([]);
 const [available, setAvailable] = useState<WidgetDef[]>(DASHBOARD_WIDGETS);
 const [loading, setLoading] = useState(true);
 const [saving, setSaving] = useState(false);

 const load = useCallback(async () => {
 try {
 const res = await fetch('/api/dashboard-widgets', { cache: 'no-store' });
 if (!res.ok) return;
 const d = await res.json();
 setWidgets(Array.isArray(d.widgets) ? d.widgets : []);
 if (Array.isArray(d.available)) setAvailable(d.available);
 } finally {
 setLoading(false);
 }
 }, []);

 useEffect(() => { void load(); }, [load]);

 const toggle = (id: string) => {
 setWidgets((prev) => (prev.includes(id) ? prev.filter((w) => w !== id) : [...prev, id]));
 };
 const move = (id: string, dir: -1 | 1) => {
 setWidgets((prev) => {
 const order = [...available.map((a) => a.id).filter((w) => prev.includes(w))];
 const extra = prev.filter((w) => !order.includes(w));
 const list = [...order, ...extra];
 const i = list.indexOf(id);
 const j = i + dir;
 if (i < 0 || j < 0 || j >= list.length) return prev;
 [list[i], list[j]] = [list[j], list[i]];
 return list;
 });
 };

 const save = async () => {
 setSaving(true);
 try {
 const res = await fetch('/api/dashboard-widgets', {
 method: 'PUT',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ widgets }),
 });
 const d = await res.json().catch(() => ({}));
 if (!res.ok) { toast.error(d.error || 'No se pudo guardar'); return; }
 setWidgets(d.widgets || widgets);
 toast.success('Widgets del dashboard guardados');
 } catch {
 toast.error('Error de conexión');
 } finally { setSaving(false); }
 };

 if (loading) return <p className="text-small text-fg-muted">Cargando widgets…</p>;

 return (
 <div className="space-y-4">
 <p className="text-small text-fg-muted">
 Activa, desactiva y ordena los bloques que ven todos los usuarios en el tablero.
 </p>
 <ul className="space-y-2">
 {widgets.map((id) => {
 const def = available.find((a) => a.id === id);
 if (!def) return null;
 return (
 <li key={id} className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface-2 px-3 py-2">
 <label className="flex min-w-0 items-center gap-2 text-small text-fg">
 <input type="checkbox" className="h-4 w-4" checked onChange={() => toggle(id)} />
 <span className="truncate">{def.label}</span>
 <span className="hidden truncate text-caption text-fg-subtle sm:inline">· {def.description}</span>
 </label>
 <div className="flex shrink-0 gap-1">
 <Button type="button" variant="ghost" size="icon" className="h-7 w-7" aria-label={`Subir ${def.label}`} onClick={() => move(id, -1)}><ArrowUp className="h-3.5 w-3.5" /></Button>
 <Button type="button" variant="ghost" size="icon" className="h-7 w-7" aria-label={`Bajar ${def.label}`} onClick={() => move(id, 1)}><ArrowDown className="h-3.5 w-3.5" /></Button>
 </div>
 </li>
 );
 })}
 {available.filter((a) => !widgets.includes(a.id)).map((def) => (
 <li key={def.id} className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-line px-3 py-2">
 <label className="flex min-w-0 items-center gap-2 text-small text-fg-muted">
 <input type="checkbox" className="h-4 w-4" checked={false} onChange={() => toggle(def.id)} />
 <span className="truncate">{def.label}</span>
 <span className="hidden truncate text-caption text-fg-subtle sm:inline">· {def.description}</span>
 </label>
 </li>
 ))}
 </ul>
 <Button type="button" onClick={() => void save()} disabled={saving}>
 {saving ? 'Guardando…' : 'Guardar widgets'}
 </Button>
 </div>
 );
}
