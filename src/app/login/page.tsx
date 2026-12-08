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
      setError('Error de conexión. Intenta de nuevo.');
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
              'linear-gradient(to right, rgba(255,255,255,0.035) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.035) 1px, transparent 1px)',
            backgroundSize: '64px 64px',
            maskImage: 'radial-gradient(ellipse at center, black 0%, transparent 68%)',
            WebkitMaskImage: 'radial-gradient(ellipse at center, black 0%, transparent 68%)',
          }}
        />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_0%,#08090a_82%)]" />
      </div>

      <main className="relative w-full max-w-[400px] animate-fade-in">
        <div className="mb-7 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-strong text-lg font-semibold text-white shadow-[0_10px_30px_-10px_rgba(16,185,129,0.65)] ring-1 ring-white/10">
            P
          </div>
          <h1 className="text-[22px] font-medium tracking-tight text-fg">Iniciar Sesión</h1>
          <p className="mt-1.5 text-[13px] text-fg-muted">Ingresa tus credenciales para continuar</p>
        </div>

        <div className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-6 shadow-[0_28px_70px_-30px_rgba(0,0,0,0.95)] backdrop-blur-xl transition-colors hover:border-white/[0.1]">
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-500/20 bg-red-500/[0.08] px-3.5 py-2.5 text-[13px] text-red-300"
              >
                {error}
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="username" className="text-[12px] font-medium text-fg-muted">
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
                  className="h-10 bg-white/[0.03] pl-9"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="password" className="text-[12px] font-medium text-fg-muted">
                  Contraseña
                </Label>
                <a
                  href="/forgot-password"
                  className="text-[11px] text-fg-subtle transition-colors hover:text-emerald-400 hover:underline"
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
                  className="h-10 bg-white/[0.03] pl-9 pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  aria-pressed={showPassword}
                  tabIndex={-1}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-fg-subtle transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand/60"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              disabled={loading}
              className="group mt-1 h-10 w-full bg-gradient-to-b from-brand to-brand-strong shadow-[0_8px_24px_-12px_rgba(16,185,129,0.8)] hover:brightness-110"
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
              <p className="pt-1 text-center text-[13px] text-fg-muted">
                No se encontró una cuenta de administrador.{' '}
                <Link href="/setup" className="text-emerald-400 hover:underline">
                  Configurar el sistema
                </Link>
              </p>
            )}
          </form>
        </div>

        <p className="mt-6 flex items-center justify-center gap-1.5 text-[11px] text-fg-subtle">
          <ShieldCheck className="h-3.5 w-3.5" />
          Acceso restringido al personal autorizado
        </p>
      </main>
    </div>
  );
}