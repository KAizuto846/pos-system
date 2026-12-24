'use client';

// Selector de tema (claro/oscuro/automático por hora) por usuario.
// Guarda la preferencia de tema en la BD (PUT /api/me/theme) y el modo
// ("auto" = oscuro de 20:00 a 07:00) en localStorage.

import { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import { Sun, Moon, Clock } from 'lucide-react';

type Theme = 'light' | 'dark';
type Mode = Theme | 'auto';

function themeForHour(): Theme {
 const h = new Date().getHours();
 return h >= 20 || h < 7 ? 'dark' : 'light';
}

export function UserThemeToggle({ initial }: { initial?: Theme }) {
 const [theme, setTheme] = useState<Theme>(initial ?? 'light');
 const [mode, setMode] = useState<Mode>(initial ?? 'light');
 const [busy, setBusy] = useState(false);

 const apply = useCallback((next: Theme) => {
 document.documentElement.classList.toggle('dark', next === 'dark');
 setTheme(next);
 }, []);

 useEffect(() => {
 let saved: Mode | null = null;
 try { saved = window.localStorage.getItem('pos.themeMode') as Mode | null; } catch { /* sin almacenamiento */ }
 const nextMode: Mode = saved ?? (initial ?? (document.documentElement.classList.contains('dark') ? 'dark' : 'light'));
 setMode(nextMode);
 if (nextMode === 'auto') apply(themeForHour());
 // eslint-disable-next-line react-hooks/exhaustive-deps
 }, []);

 useEffect(() => {
 if (mode !== 'auto') return;
 const timer = setInterval(() => apply(themeForHour()), 60000);
 return () => clearInterval(timer);
 }, [mode, apply]);

 const switchTo = async (next: Mode) => {
 if (busy || next === mode) return;
 const resolved: Theme = next === 'auto' ? themeForHour() : next;
 if (next === 'auto' && resolved === theme) {
 setMode('auto'); setBusy(true);
 try {
 const res = await fetch('/api/me/theme', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ theme: resolved }) });
 if (!res.ok) throw new Error('bad');
 try { window.localStorage.setItem('pos.themeMode', 'auto'); } catch { /* sin almacenamiento */ }
 toast.success('Tema automático guardado (oscuro 20:00–07:00)');
 } catch {
 toast.error('No se pudo guardar tu preferencia');
 } finally { setBusy(false); }
 return;
 }
 setBusy(true);
 apply(resolved);
 setMode(next);
 try { window.localStorage.setItem('pos.themeMode', next); } catch { /* sin almacenamiento */ }
 try {
 const res = await fetch('/api/me/theme', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ theme: resolved }) });
 if (!res.ok) throw new Error('bad');
 toast.success(next === 'auto' ? 'Tema automático guardado (oscuro 20:00–07:00)' : resolved === 'dark' ? 'Tema oscuro guardado' : 'Tema claro guardado');
 } catch {
 toast.error('No se pudo guardar tu preferencia');
 apply(theme); setMode(mode);
 } finally { setBusy(false); }
 };

 const base = 'flex h-9 w-9 items-center justify-center rounded-lg border transition-colors';
 const active = 'border-brand-strong bg-brand-strong/10 text-brand-strong';
 const inactive = 'border-line text-fg-muted hover:bg-surface-3';

 return (
 <div className="flex items-center gap-1 rounded-xl border border-line bg-surface p-1 shadow-card" title="Tema del sistema (se guarda por usuario)" role="group" aria-label="Elegir tema claro, oscuro o automático">
 <button type="button" className={`${base} ${mode === 'light' ? active : inactive}`} onClick={() => switchTo('light')} aria-pressed={mode === 'light'} disabled={busy} aria-label="Tema claro">
 <Sun className="h-4 w-4" />
 </button>
 <button type="button" className={`${base} ${mode === 'dark' ? active : inactive}`} onClick={() => switchTo('dark')} aria-pressed={mode === 'dark'} disabled={busy} aria-label="Tema oscuro">
 <Moon className="h-4 w-4" />
 </button>
 <button type="button" className={`${base} ${mode === 'auto' ? active : inactive}`} onClick={() => switchTo('auto')} aria-pressed={mode === 'auto'} disabled={busy} aria-label="Tema automático según la hora" title="Automático: oscuro de 20:00 a 07:00">
 <Clock className="h-4 w-4" />
 </button>
 </div>
 );
}
