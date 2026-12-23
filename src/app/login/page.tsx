'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { signIn } from 'next-auth/react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import Link from 'next/link';
import { ArrowRight, Eye, EyeOff, Loader2, LockKeyhole, ShieldCheck, User } from 'lucide-react';

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [hasAdmin, setHasAdmin] = useState<boolean | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [connectionError, setConnectionError] = useState(false);

  useEffect(() => {
    fetch('/api/auth/register')
      .then((res) => res.json())
      .then((data) => {
        if (data.hasAdmin === false) {
          router.push('/setup');
          return;
        }
        setHasAdmin(data.hasAdmin ?? true);
      })
      .catch(() => setHasAdmin(false));
  }, [router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
     setError('');
     setConnectionError(false);
     setLoading(true);

    try {
      const result = await signIn('credentials', {
        username,
        password,
        redirect: false,
      });

      console.log('[Login] signIn result:', result);

      if (result?.error) {
        setError('Usuario o contraseña incorrectos');
        setLoading(false);
        return;
      }

      if (result?.ok) {
        // Hard redirect para forzar recarga y detectar sesión
        window.location.href = '/';
      } else {
        setError('Error al iniciar sesión');
        setLoading(false);
      }
    } catch (err) {
      console.error('[Login] Error:', err);
      setConnectionError(true);
      setError('No hay conexión con el servidor del POS. ¿Sigue abierto en esta computadora?');
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-canvas px-4 py-10">
      {/* Fondo: halo de acento + malla tenue, sin cajas duras */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute left-1/2 top-[-20%] h-[560px] w-[860px] -translate-x-1/2 rounded-full bg-brand/[0.09] blur-[130px]" />
        <div className="absolute bottom-[-25%] right-[-10%] h-[420px] w-[420px] rounded-full bg-brand/[0.05] blur-[120px]" />
        <div
          className="absolute inset-0 opacity-70"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(22,24,26,0.05) 1px, transparent 1px), linear-gradient(to bottom, rgba(22,24,26,0.05) 1px, transparent 1px)',
            backgroundSize: '64px 64px',
            maskImage: 'radial-gradient(ellipse at center, black 0%, transparent 68%)',
            WebkitMaskImage: 'radial-gradient(ellipse at center, black 0%, transparent 68%)',
          }}
        />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_0%,#eef0f2_82%)]" />
      </div>

      <main className="relative w-full max-w-[400px] animate-fade-in">
        <div className="mb-7 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-strong text-lg font-semibold text-white shadow-[0_6px_18px_-8px_rgba(5,150,105,0.45)] ring-1 ring-brand/20">
            P
          </div>
          <h1 className="text-title font-medium tracking-tight text-fg">Iniciar Sesión</h1>
          <p className="mt-1.5 text-small text-fg-muted">Ingresa tus credenciales para continuar</p>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-6 shadow-[0_24px_60px_-28px_rgba(22,24,26,0.25)] transition-colors hover:border-line-strong">
          <form id="login-form" onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div
               role="alert"
               className="rounded-lg border border-danger-200 bg-danger-50 px-3.5 py-2.5 text-small text-danger-700 dark:border-danger-800 dark:bg-danger-950/40 dark:text-danger-300"
               >
               <p>{error}</p>
               {connectionError && (
               <button
               type="button"
               onClick={() => {
               const form = document.getElementById('login-form') as HTMLFormElement | null;
               form?.requestSubmit();
               }}
               className="mt-1.5 font-medium underline underline-offset-2 hover:no-underline"
               >
               Reintentar
               </button>
               )}
               </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="username" className="text-small font-medium text-fg-muted">
                Usuario
              </Label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle" />
                <Input
                  id="username"
                  type="text"
                  placeholder="Usuario"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                  required
                  disabled={loading}
                  className="bg-canvas pl-9"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="password" className="text-small font-medium text-fg-muted">
                  Contraseña
                </Label>
                <a
                  href="/forgot-password"
                  className="text-caption text-fg-subtle transition-colors hover:text-ok-400 hover:underline"
                >
                  ¿Olvidaste tu contraseña?
                </a>
              </div>
              <div className="relative">
                <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle" />
                <Input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Contraseña"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                  disabled={loading}
                  className="bg-canvas pl-9 pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  aria-pressed={showPassword}
                  tabIndex={-1}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-fg-subtle transition-colors hover:bg-ink-900/60 hover:text-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand/60"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              disabled={loading}
              className="group mt-1 h-11 w-full bg-brand-strong text-white hover:bg-brand"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Iniciando sesión...
                </>
              ) : (
                <>
                  Iniciar Sesión
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </>
              )}
            </Button>

            {hasAdmin === false && (
              <p className="pt-1 text-center text-small text-fg-muted">
                No se encontró una cuenta de administrador.{' '}
                <Link href="/setup" className="text-ok-400 hover:underline">
                  Configurar el sistema
                </Link>
              </p>
            )}
          </form>
        </div>

        <p className="mt-6 flex items-center justify-center gap-1.5 text-caption text-fg-subtle">
          <ShieldCheck className="h-3.5 w-3.5" />
          Acceso restringido al personal autorizado
        </p>
      </main>
    </div>
  );
}