'use client';

// Mi cuenta: foto de perfil + datos del usuario, y (ADMIN) la gestión de la
// barra lateral: qué ventanas se ocultan del menú y quedan dentro de esta
// misma ventana como accesos directos.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import toast from 'react-hot-toast';
import {
  ArrowLeft, ArrowUpRight, Camera, Loader2, Trash2, PanelLeft, Check,
  LayoutDashboard, ShoppingCart, Package, UserRound, CalendarDays, Truck,
  Wallet, Receipt, ClipboardList, BarChart3, Users, Percent, ShieldCheck,
  Upload, Cloud, Workflow, Megaphone, TrendingUp, Settings2, MessageCircle,
  Hourglass, Sparkles, type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { HIDEABLE_WINDOWS } from '@/lib/sidebar-prefs';
import { CashierWindowsSection } from '../admin/cashier-windows-section';
import { setSidebarHiddenCache, useSidebarPrefs } from '@/hooks/useSidebarPrefs';
import { useWindowAccess } from '@/hooks/useWindowAccess';
import { isWindowAllowed, type WindowDef } from '@/lib/window-access';
import { cn } from '@/lib/utils';

const WINDOW_ICONS: Record<string, LucideIcon> = {
  '/': LayoutDashboard,
  '/pos': ShoppingCart,
  '/products': Package,
  '/customers': UserRound,
  '/calendar': CalendarDays,
  '/suppliers': Truck,
  '/payment-methods': Wallet,
  '/sales': Receipt,
  '/vencimientos': Hourglass,
  '/orders': ClipboardList,
  '/reports': BarChart3,
  '/users': Users,
  '/taxes': Percent,
  '/audit': ShieldCheck,
  '/importar': Upload,
  '/sync': Cloud,
  '/automatizaciones': Workflow,
  '/mensajes': Megaphone,
  '/rentabilidad': TrendingUp,
  '/admin': Settings2,
  '/admin/whatsapp': MessageCircle,
};

function iconFor(href: string): LucideIcon {
  return WINDOW_ICONS[href] || Sparkles;
}

export default function AccountPage() {
  const router = useRouter();
  const { data: session, update } = useSession();
  const isAdmin = session?.user?.role === 'ADMIN';
  const { allowed: cashierWindows } = useWindowAccess();
  const { hidden } = useSidebarPrefs();
  const [windows, setWindows] = useState<WindowDef[]>(HIDEABLE_WINDOWS);
  const [savingPrefs, setSavingPrefs] = useState(false);

  const [avatar, setAvatar] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/me/avatar', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setAvatar(data.avatar ?? null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // Catálogo completo de ventanas (para el panel del administrador).
  useEffect(() => {
    if (!isAdmin) return;
    fetch('/api/sidebar-prefs', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.windows)) setWindows(d.windows as WindowDef[]);
      })
      .catch(() => undefined);
  }, [isAdmin]);

  const toggleHidden = async (href: string) => {
    if (savingPrefs) return;
    const next = hidden.includes(href) ? hidden.filter((h) => h !== href) : [...hidden, href];
    setSidebarHiddenCache(next); // optimista: el sidebar se actualiza al instante
    setSavingPrefs(true);
    try {
      const res = await fetch('/api/sidebar-prefs', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hidden: next }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSidebarHiddenCache(hidden);
        toast.error(d.error || 'No se pudo guardar la barra lateral');
        return;
      }
      if (Array.isArray(d.hidden)) setSidebarHiddenCache(d.hidden as string[]);
      toast.success(next.includes(href) ? 'Ventana movida a Mi cuenta' : 'Ventana de vuelta en la barra lateral');
    } catch {
      setSidebarHiddenCache(hidden);
      toast.error('Error de conexión al guardar');
    } finally {
      setSavingPrefs(false);
    }
  };

  const pickFile = () => fileRef.current?.click();

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) {
      toast.error('Usa una imagen PNG o JPG');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      toast.error('La imagen es demasiado grande (máx 8 MB)');
      return;
    }
    setSaving(true);
    try {
      // Se redimensiona en el navegador (canvas) a 256x256 JPEG. Así no se
      // depende de `sharp` en el servidor, que en Windows empaquetado no
      // encontraba su binario nativo y hacía fallar la subida.
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
          try {
            const S = 256;
            const canvas = document.createElement('canvas');
            canvas.width = S;
            canvas.height = S;
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('sin canvas');
            const scale = Math.max(S / img.width, S / img.height);
            const w = img.width * scale;
            const h = img.height * scale;
            ctx.drawImage(img, (S - w) / 2, (S - h) / 2, w, h);
            resolve(canvas.toDataURL('image/jpeg', 0.82));
          } catch (err) {
            reject(err instanceof Error ? err : new Error('No se pudo procesar la imagen'));
          } finally {
            URL.revokeObjectURL(url);
          }
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error('No se pudo leer la imagen'));
        };
        img.src = url;
      });
      const res = await fetch('/api/me/avatar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: dataUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'No se pudo guardar la foto');
        return;
      }
      setAvatar(data.avatar);
      // Refresca la sesión JWT para que el sidebar vea la foto nueva al instante
      await update({ avatar: data.avatar });
      toast.success('Foto de perfil actualizada');
    } catch {
      toast.error('Error al procesar la imagen');
    } finally {
      setSaving(false);
    }
  };

  const removeAvatar = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/me/avatar', { method: 'DELETE' });
      if (!res.ok) {
        toast.error('No se pudo eliminar la foto');
        return;
      }
      setAvatar(null);
      await update({ avatar: null });
      toast.success('Foto eliminada');
    } finally {
      setSaving(false);
    }
  };

  const name = session?.user?.name || '';
  const initial = name.trim().charAt(0).toUpperCase() || 'U';

  // Ventanas ocultas que este usuario puede abrir (se muestran como accesos).
  const hiddenWindows = useMemo(
    () =>
      windows.filter(
        (w) =>
          hidden.includes(w.href) &&
          (isAdmin || isWindowAllowed(session?.user?.role, w.href, cashierWindows))
      ),
    [windows, hidden, isAdmin, session?.user?.role, cashierWindows]
  );

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
      <div className="flex items-center gap-3">
        <Button variant="outline" size="icon" onClick={() => router.back()} title="Regresar" aria-label="Regresar" className="h-9 w-9 flex-shrink-0">
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div>
          <h1 className="text-h1 font-semibold tracking-tight text-fg">Mi cuenta</h1>
          <p className="mt-1 text-body text-fg-muted">Tu información, foto de perfil y organización de la barra lateral</p>
        </div>
      </div>

      <Card className="flex flex-col border-line bg-surface">
        <CardHeader>
          <CardTitle className="text-body font-medium text-fg">Foto de perfil</CardTitle>
          <CardDescription>
            Se muestra en la barra lateral junto a tu nombre. Se recorta a un cuadrado automáticamente.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col items-center gap-4">
          {loading ? (
            <div className="flex h-32 w-32 items-center justify-center rounded-full border border-line bg-surface-3">
              <Loader2 className="h-6 w-6 animate-spin text-fg-subtle" />
            </div>
          ) : (
            <>
              {avatar ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={avatar}
                  alt="Mi foto de perfil"
                  className="h-32 w-32 rounded-full object-cover ring-2 ring-line"
                />
              ) : (
                <div className="flex h-32 w-32 items-center justify-center rounded-full bg-brand/15 text-4xl font-semibold text-brand-strong">
                  {initial}
                </div>
              )}
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={onFile}
              />
              <div className="flex items-center gap-2">
                <Button onClick={pickFile} disabled={saving} className="gap-2">
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
                  {avatar ? 'Cambiar foto' : 'Subir foto'}
                </Button>
                {avatar && (
                  <Button variant="outline" onClick={removeAvatar} disabled={saving} className="gap-2">
                    <Trash2 className="h-4 w-4" />
                    Quitar
                  </Button>
                )}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card className="flex flex-col border-line bg-surface">
        <CardHeader>
          <CardTitle className="text-body font-medium text-fg">Mis datos</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <div className="flex items-center justify-between rounded-lg border border-line bg-surface-3/60 px-4 py-2.5">
            <span className="text-fg-subtle">Nombre</span>
            <span className="font-medium text-fg">{name || '—'}</span>
          </div>
          <div className="flex items-center justify-between rounded-lg border border-line bg-surface-3/60 px-4 py-2.5">
            <span className="text-fg-subtle">Rol</span>
            <span className="font-medium text-fg">{session?.user?.role || '—'}</span>
          </div>
        </CardContent>
      </Card>

      {/* Ventanas movidas a Mi cuenta (accesos directos) */}
      {hiddenWindows.length > 0 && (
        <Card className="flex flex-col border-line bg-surface">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-body font-medium text-fg">
              <PanelLeft className="h-4 w-4 text-brand-strong" />
              Ventanas en Mi cuenta
            </CardTitle>
            <CardDescription>
              Estas ventanas se quitaron de la barra lateral y quedaron guardadas aquí para abrirlas con un clic.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-2 sm:grid-cols-2">
              {hiddenWindows.map((w) => {
                const Icon = iconFor(w.href);
                return (
                  <Link
                    key={w.href}
                    href={w.href}
                    className="group flex items-center justify-between gap-2 rounded-xl border border-line bg-surface-2 px-3 py-2.5 text-small text-fg transition-colors hover:bg-surface-3"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Icon className="h-4 w-4 shrink-0 text-brand-strong" />
                      <span className="truncate font-medium">{w.label}</span>
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-fg-subtle transition-colors group-hover:text-fg" />
                  </Link>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Administrador: elegir qué ventanas se ocultan de la barra lateral */}
      {isAdmin && (
        <Card className="flex flex-col border-line bg-surface lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-body font-medium text-fg">
              <PanelLeft className="h-4 w-4 text-brand-strong" />
              Barra lateral
            </CardTitle>
            <CardDescription>
              Desactiva las ventanas que no quieras en la barra lateral: se ocultan del menú y aparecen arriba, dentro de Mi cuenta.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-2 sm:grid-cols-2">
              {windows.map((w) => {
                const Icon = iconFor(w.href);
                const visible = !hidden.includes(w.href);
                return (
                  <button
                    key={w.href}
                    type="button"
                    role="switch"
                    aria-checked={visible}
                    disabled={savingPrefs}
                    onClick={() => void toggleHidden(w.href)}
                    className={cn(
                      'flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 disabled:opacity-60',
                      visible
                        ? 'border-line bg-surface-2 hover:bg-surface-3'
                        : 'border-dashed border-line bg-transparent hover:bg-surface-2'
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Icon className={cn('h-4 w-4 shrink-0', visible ? 'text-brand-strong' : 'text-fg-subtle')} />
                      <span className={cn('truncate text-small font-medium', visible ? 'text-fg' : 'text-fg-muted')}>
                        {w.label}
                      </span>
                    </span>
                    <span
                      className={cn(
                        'flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors',
                        visible ? 'bg-brand' : 'bg-line-strong'
                      )}
                      aria-hidden
                    >
                      <span
                        className={cn(
                          'flex h-4 w-4 items-center justify-center rounded-full bg-white shadow-sm transition-transform',
                          visible ? 'translate-x-[16px]' : 'translate-x-0'
                        )}
                      >
                        {visible && <Check className="h-2.5 w-2.5 text-brand-strong" />}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="mt-3 text-caption text-fg-subtle">
              Las ventanas ocultas siguen funcionando por URL y para los demás roles según sus permisos; solo salen del menú lateral.
            </p>
          </CardContent>
        </Card>
      )}

 {/* Administrador: pestañas (ventanas) que ve el rol CAJERO */}
 {isAdmin && (
 <Card className="flex flex-col border-line bg-surface">
 <CardHeader>
 <CardTitle className="flex items-center gap-2 text-body font-medium text-fg">
 <Users className="h-4 w-4 text-brand-strong" />
 Ventanas del cajero
 </CardTitle>
 <CardDescription>
 Elige las pestañas que pueden ver los usuarios de tipo cajero. Puedes marcar todas
 las permitidas; la sugerencia es la configuración recomendada de fábrica.
 </CardDescription>
 </CardHeader>
 <CardContent>
 <CashierWindowsSection />
 </CardContent>
 </Card>
 )}
    </div>
  );
}
