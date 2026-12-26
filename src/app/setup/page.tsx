'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from '@/components/ui/card';
import { Store, Server, Monitor, Settings, CheckCircle } from 'lucide-react';

type Step = 'welcome' | 'business' | 'admin' | 'network' | 'complete';

export default function SetupPage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>('welcome');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Business config
  const [businessName, setBusinessName] = useState('Mi Negocio');
  const [deviceName, setDeviceName] = useState('');
  useEffect(() => {
    setDeviceName(
      typeof window !== 'undefined' && window.location.hostname && !['localhost', '127.0.0.1'].includes(window.location.hostname)
        ? window.location.hostname
        : 'Equipo-1'
    );
  }, []);

  // Admin config
  const [adminUsername, setAdminUsername] = useState('');
  const [adminName, setAdminName] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');

  // Network config
  const [serverMode, setServerMode] = useState<'server'>('server');
  const [serverPort, setServerPort] = useState('3000');

  // Check if setup is needed
  useEffect(() => {
    fetch('/api/auth/register')
      .then((res) => res.json())
      .then((data) => {
        if (data.hasAdmin) {
          router.push('/login');
        }
      })
      .catch(() => {});
  }, [router]);

  const handleBusinessSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessName.trim()) {
      setError('Por favor ingrese el nombre del negocio');
      return;
    }
    setError('');
    setStep('admin');
  };

  const handleAdminSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminUsername.trim() || !adminName.trim()) {
      setError('Por favor complete todos los campos');
      return;
    }
    if (adminPassword.length < 8) {
 setError('La contraseña debe tener al menos 8 caracteres');
 return;
 }
 if (adminPassword !== adminConfirmPassword) {
      setError('Las contrasenas no coinciden');
      return;
    }
    setError('');
    setStep('network');
  };

  const handleNetworkSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setStep('complete');
  };

  const handleFinish = async () => {
    setLoading(true);
    setError('');

    try {
      // Create admin account
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: adminUsername,
          name: adminName,
          password: adminPassword,
        }),
      });

      if (!res.ok) {
 const data = await res.json().catch(() => null);
 const details = data?.details && typeof data.details === 'object'
 ? Object.values(data.details as Record<string, string[]>).flat().filter(Boolean).join(' · ')
 : '';
 throw new Error(`${data?.error || 'Error al crear usuario'}${details ? `: ${details}` : ''}`);
 }

 // Persist business/device config in the database (works in web and desktop)
      const cfgRes = await fetch('/api/setup/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessName,
          deviceName: deviceName || window.location.hostname || 'Equipo-1',
          serverPort,
        }),
      });
      if (!cfgRes.ok) {
        const data = await cfgRes.json().catch(() => null);
        throw new Error(data?.error || 'Error al guardar la configuracion');
      }

      localStorage.setItem('pos-business-name', businessName);
      localStorage.setItem('pos-device-name', deviceName || window.location.hostname || 'Equipo-1');
      localStorage.setItem('pos-server-mode', 'server');
      localStorage.setItem('pos-server-port', serverPort);

      router.push('/login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al completar la configuracion');
      setLoading(false);
    }
  };

  const steps: { key: Step; label: string; icon: React.ReactNode }[] = [
    { key: 'welcome', label: 'Bienvenido', icon: <Store className="h-4 w-4" /> },
    { key: 'business', label: 'Negocio', icon: <Store className="h-4 w-4" /> },
    { key: 'admin', label: 'Usuario', icon: <Settings className="h-4 w-4" /> },
    { key: 'network', label: 'Red', icon: <Server className="h-4 w-4" /> },
    { key: 'complete', label: 'Listo', icon: <CheckCircle className="h-4 w-4" /> },
  ];

  const currentStepIndex = steps.findIndex((s) => s.key === step);

  return (
    <div className="min-h-screen flex items-center justify-center bg-canvas p-4">
      <div className="w-full max-w-md">
        {/* Progress indicator */}
        <p className="mb-2 text-center text-smallall font-medium text-fg-muted" role="status" aria-live="polite">
         Paso {currentStepIndex + 1} de {steps.length} · {steps[currentStepIndex]?.label}
         </p>
         <div className="mb-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
         <div
         className="h-full rounded-full bg-ok-700 transition-colors"
         style={{ width: `${((currentStepIndex + 1) / steps.length) * 100}%` }}
         />
         </div>
         <div className="flex items-center justify-center gap-2 mb-6">
         {steps.map((s, i) => (
         <div key={s.key} className="flex items-center" aria-current={i === currentStepIndex ? 'step' : undefined}>
         <div
         aria-label={`Paso ${i + 1}: ${s.label}${i < currentStepIndex ? ' (completado)' : ''}`}
         className={`flex items-center justify-center w-8 h-8 rounded-full text-small font-medium ${
         i <= currentStepIndex
         ? 'bg-ok-700 text-canvas'
         : 'bg-surface-3 text-fg-subtle'
         }`}
         >
                {i < currentStepIndex ? (
                  <CheckCircle className="h-4 w-4" />
                ) : (
                  s.icon
                )}
              </div>
              {i < steps.length - 1 && (
                <div
                  className={`w-8 h-0.5 mx-1 ${
                    i < currentStepIndex ? 'bg-ok-700' : 'bg-surface-3'
                  }`}
                />
              )}
            </div>
          ))}
        </div>

        {/* Welcome step */}
        {step === 'welcome' && (
          <Card className="border-line bg-surface">
            <CardHeader className="text-center">
              <div className="mx-auto w-16 h-16 bg-ok-700 rounded-full flex items-center justify-center mb-4">
                <Store className="h-8 w-8 text-canvas" />
              </div>
              <CardTitle className="text-2xl text-fg">Bienvenido a Helios</CardTitle>
              <CardDescription className="text-fg-subtle">
                Configura tu sistema de punto de venta en unos simples pasos
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-4 text-small">
                <div className="flex items-center gap-2 text-fg-muted">
                  <Monitor className="h-4 w-4 text-ok-700" />
                  Multi-dispositivo
                </div>
                <div className="flex items-center gap-2 text-fg-muted">
                  <Server className="h-4 w-4 text-ok-700" />
                  Sincronizacion en tiempo real
                </div>
                <div className="flex items-center gap-2 text-fg-muted">
                  <Settings className="h-4 w-4 text-ok-700" />
                  Actualizaciones automaticas
                </div>
                <div className="flex items-center gap-2 text-fg-muted">
                  <CheckCircle className="h-4 w-4 text-ok-700" />
                  Facil de usar
                </div>
              </div>
            </CardContent>
            <CardFooter>
              <Button className="w-full" onClick={() => setStep('business')}>
                Comenzar configuracion
              </Button>
            </CardFooter>
          </Card>
        )}

        {/* Business info step */}
        {step === 'business' && (
          <Card className="border-line bg-surface">
            <CardHeader>
              <CardTitle className="text-xl text-fg">Informacion del Negocio</CardTitle>
              <CardDescription className="text-fg-subtle">
                Configura los datos basicos de tu negocio
              </CardDescription>
            </CardHeader>
            <form onSubmit={handleBusinessSubmit}>
              <CardContent className="space-y-4">
                {error && (
                  <div className="rounded-md bg-danger-600/20 border border-danger-600/50 px-4 py-3 text-small text-danger-700">
                    {error}
                  </div>
                )}
                <div className="space-y-2">
                  <Label htmlFor="businessName">Nombre del Negocio</Label>
                  <Input
                    id="businessName"
                    type="text"
                    placeholder="Mi Negocio"
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="deviceName">Nombre del Dispositivo</Label>
                  <Input
                    id="deviceName"
                    type="text"
                    placeholder="PC-Caja"
                    value={deviceName}
                    onChange={(e) => setDeviceName(e.target.value)}
                  />
                  <p className="text-caption text-fg-subtle">
                    Identifica este dispositivo en la red (ej: PC-Caja, Terminal-1)
                  </p>
                </div>
              </CardContent>
              <CardFooter className="flex justify-between">
                <Button type="button" variant="outline" onClick={() => setStep('welcome')}>
                  Atras
                </Button>
                <Button type="submit">Siguiente</Button>
              </CardFooter>
            </form>
          </Card>
        )}

        {/* Admin account step */}
        {step === 'admin' && (
          <Card className="border-line bg-surface">
            <CardHeader>
              <CardTitle className="text-xl text-fg">Crear Usuario Administrador</CardTitle>
              <CardDescription className="text-fg-subtle">
                Este usuario tendra acceso total al sistema
              </CardDescription>
            </CardHeader>
            <form onSubmit={handleAdminSubmit}>
              <CardContent className="space-y-4">
                {error && (
                  <div className="rounded-md bg-danger-600/20 border border-danger-600/50 px-4 py-3 text-small text-danger-700">
                    {error}
                  </div>
                )}
                <div className="space-y-2">
                  <Label htmlFor="adminUsername">Usuario</Label>
                  <Input
                    id="adminUsername"
                    type="text"
                    placeholder="admin"
                    value={adminUsername}
                    onChange={(e) => setAdminUsername(e.target.value)}
                    required
                    minLength={3}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="adminName">Nombre Completo</Label>
                  <Input
                    id="adminName"
                    type="text"
                    placeholder="Tu nombre"
                    value={adminName}
                    onChange={(e) => setAdminName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="adminPassword">Contrasena</Label>
                  <Input
                    id="adminPassword"
                    type="password"
                    placeholder="Mínimo 8 caracteres"
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    required
                    minLength={6}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="adminConfirmPassword">Confirmar Contrasena</Label>
                  <Input
                    id="adminConfirmPassword"
                    type="password"
                    placeholder="Repite la contrasena"
                    value={adminConfirmPassword}
                    onChange={(e) => setAdminConfirmPassword(e.target.value)}
                    required
                    minLength={6}
                  />
                </div>
              </CardContent>
              <CardFooter className="flex justify-between">
                <Button type="button" variant="outline" onClick={() => setStep('business')}>
                  Atras
                </Button>
                <Button type="submit">Siguiente</Button>
              </CardFooter>
            </form>
          </Card>
        )}

        {/* Network config step */}
        {step === 'network' && (
          <Card className="border-line bg-surface">
            <CardHeader>
              <CardTitle className="text-xl text-fg">Configuracion de Red</CardTitle>
              <CardDescription className="text-fg-subtle">
                Define como se conectara este dispositivo a la red
              </CardDescription>
            </CardHeader>
            <form onSubmit={handleNetworkSubmit}>
              <CardContent className="space-y-4">
                {error && (
                  <div className="rounded-md bg-danger-600/20 border border-danger-600/50 px-4 py-3 text-small text-danger-700">
                    {error}
                  </div>
                )}
                <div className="space-y-3">
                  <Label>Modo de Operacion</Label>
                  <div className="space-y-2">
                    <label className="flex items-center gap-3 p-3 rounded-lg border border-line bg-surface-2 cursor-pointer hover:bg-surface-3 transition-colors">
                      <input
                        type="radio"
                        name="mode"
                        value="server"
                        checked={serverMode === 'server'}
                        onChange={() => setServerMode('server')}
                        className="text-ok-700"
                      />
                      <div>
                        <div className="text-small font-medium text-fg">Sincronizacion P2P</div>
                        <div className="text-caption text-fg-subtle">
                          Este dispositivo ejecuta su propia base de datos y se sincroniza de igual a igual con los demas equipos en la red.
                        </div>
                      </div>
                    </label>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="serverPort">Puerto del Servidor</Label>
                  <Input
                    id="serverPort"
                    type="number"
                    placeholder="3000"
                    value={serverPort}
                    onChange={(e) => setServerPort(e.target.value)}
                    min="1"
                    max="65535"
                  />
                </div>

                {serverMode === 'server' && (
                  <div className="rounded-md bg-info-b-600/20 border border-info-b-600/50 px-4 py-3 text-small text-info-b-700">
                    <p>Este dispositivo ejecutara su propia base de datos y se sincronizara automaticamente (P2P) con los demas equipos de la red.</p>
                  </div>
                )}
              </CardContent>
              <CardFooter className="flex justify-between">
                <Button type="button" variant="outline" onClick={() => setStep('admin')}>
                  Atras
                </Button>
                <Button type="submit">Siguiente</Button>
              </CardFooter>
            </form>
          </Card>
        )}

        {/* Complete step */}
        {step === 'complete' && (
          <Card className="border-line bg-surface">
            <CardHeader className="text-center">
              <div className="mx-auto w-16 h-16 bg-ok-700 rounded-full flex items-center justify-center mb-4">
                <CheckCircle className="h-8 w-8 text-canvas" />
              </div>
              <CardTitle className="text-2xl text-fg">Configuracion Completa</CardTitle>
              <CardDescription className="text-fg-subtle">
                Tu sistema POS esta listo para usar
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-lg bg-surface-2 p-4 space-y-2">
                <div className="flex justify-between text-small">
                  <span className="text-fg-subtle">Negocio:</span>
                  <span className="text-fg">{businessName}</span>
                </div>
                <div className="flex justify-between text-small">
                  <span className="text-fg-subtle">Dispositivo:</span>
                  <span className="text-fg">{deviceName}</span>
                </div>
                <div className="flex justify-between text-small">
                  <span className="text-fg-subtle">Modo:</span>
                  <Badge variant="outline" className="text-ok-700 border-ok-500/50">
                    P2P (Sincronizacion entre equipos)
                  </Badge>
                </div>
                <div className="flex justify-between text-small">
                  <span className="text-fg-subtle">Puerto:</span>
                  <span className="text-fg">{serverPort}</span>
                </div>
              </div>
            {error && (
 <div role="alert" className="rounded-md bg-danger-600/20 border border-danger-600/50 px-4 py-3 text-small text-danger-700">
 {error}
 </div>
 )}
 </CardContent>
            <CardFooter>
              <Button className="w-full" onClick={handleFinish} disabled={loading}>
                {loading ? 'Configurando...' : 'Iniciar Helios'}
              </Button>
            </CardFooter>
          </Card>
        )}
      </div>
    </div>
  );
}
