'use client';

// Selector de tema (claro/oscuro) por usuario. Guarda la preferencia en la
// BD (PUT /api/me/theme) y la aplica al instante con la clase .dark en <html>.
// Se muestra en el dashboard de cada usuario — la preferencia se recuerda
// en cada inicio de sesión (el layout la lee del usuario autenticado).

import { useState, useEffect } from 'react';
import { useSession } from 'next-auth/react';
import toast from 'react-hot-toast';
import { Sun, Moon } from 'lucide-react';

export function UserThemeToggle({ initial }: { initial?: 'light' | 'dark' }) {
 const { data: session } = useSession();
 const [theme, setTheme] = useState<'light' | 'dark'>(initial ?? 'light');
 const [busy, setBusy] = useState(false);

 // Si no vino SSR, leer el estado real del DOM al montar
 useEffect(() => {
 if (initial) return;
 setTheme(document.documentElement.classList.contains('dark') ? 'dark' : 'light');
 // eslint-disable-next-line react-hooks/exhaustive-deps
 }, []);

 const switchTo = async (next: 'light' | 'dark') => {
 if (busy || next === theme) return;
 setBusy(true);
 document.documentElement.classList.toggle('dark', next === 'dark');
 setTheme(next);
 try {
 const res = await fetch('/api/me/theme', {
 method: 'PUT',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ theme: next }),
 });
 if (!res.ok) {
 const data = await res.json().catch(() => ({}));
 toast.error(data.error || 'No se pudo guardar tu preferencia');
 document.documentElement.classList.toggle('dark', theme === 'dark');
 setTheme(theme);
 } else {
 toast.success(next === 'dark' ? 'Tema oscuro guardado' : 'Tema claro guardado');
 }
 } catch {
 toast.error('Error de conexión');
 document.documentElement.classList.toggle('dark', theme === 'dark');
 setTheme(theme);
 } finally {
 setBusy(false);
 }
 };

 const base = 'flex h-9 w-9 items-center justify-center rounded-lg border transition-colors';
 const active = 'border-brand-strong bg-brand-strong/10 text-brand-strong';
 const inactive = 'border-line text-fg-muted hover:bg-surface-3';

 return (
 <div
 className="flex items-center gap-1 rounded-xl border border-line bg-surface p-1 shadow-[0_1px_3px_rgba(22,24,26,0.06)]"
 title="Tema del sistema (se guarda por usuario)"
 role="group"
 aria-label="Elegir tema claro u oscuro"
 >
 <button
 type="button"
 className={`${base} ${theme === 'light' ? active : inactive}`}
 onClick={() => switchTo('light')}
 aria-pressed={theme === 'light'}
 disabled={busy}
 >
 <Sun className="h-4 w-4" />
 </button>
 <button
 type="button"
 className={`${base} ${theme === 'dark' ? active : inactive}`}
 onClick={() => switchTo('dark')}
 aria-pressed={theme === 'dark'}
 disabled={busy}
 >
 <Moon className="h-4 w-4" />
 </button>
 </div>
 );
}
