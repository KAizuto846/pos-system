'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Circle, X } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';

const KEY = 'pos.onboarding.dismissed';

/** Primeros pasos para una instalación nueva; se descarta y no vuelve a salir. */
export default function OnboardingCard({ hasProducts }: { hasProducts: boolean }) {
 const [visible, setVisible] = useState(false);

 useEffect(() => {
 let dismissed = false;
 try { dismissed = window.localStorage.getItem(KEY) === '1'; } catch { /* sin almacenamiento */ }
 setVisible(!dismissed);
 }, []);

 if (!visible) return null;

 const steps: Array<{ label: string; href: string; done: boolean }> = [
 { label: 'Registra la apertura de caja', href: '/pos', done: false },
 { label: 'Agrega o importa tus productos', href: hasProducts ? '/products' : '/importar', done: hasProducts },
 { label: 'Haz tu primera venta', href: '/pos', done: false },
 { label: 'Configura un respaldo', href: '/importar', done: false },
 ];

 return (
 <Card className="border-line bg-surface shadow-card">
 <CardContent className="flex flex-col gap-3 pt-5 sm:flex-row sm:items-center sm:justify-between">
 <div className="min-w-0">
 <p className="text-body font-medium text-fg">Primeros pasos</p>
 <p className="mt-0.5 text-small text-fg-muted">Deja el sistema listo en cuatro movimientos.</p>
 <ul className="mt-2 grid gap-1 sm:grid-cols-2">
 {steps.map((s) => (
 <li key={s.label}>
 <Link href={s.href} className="flex items-center gap-2 text-small text-fg-muted hover:text-fg">
 {s.done ? <CheckCircle2 className="h-4 w-4 text-brand-strong" aria-hidden /> : <Circle className="h-4 w-4 text-fg-subtle" aria-hidden />}
 <span className={s.done ? 'line-through' : ''}>{s.label}</span>
 </Link>
 </li>
 ))}
 </ul>
 </div>
 <button
 type="button"
 onClick={() => {
 try { window.localStorage.setItem(KEY, '1'); } catch { /* sin almacenamiento */ }
 setVisible(false);
 }}
 className="flex shrink-0 items-center gap-1 self-start rounded-md px-2 py-1 text-small text-fg-subtle hover:bg-surface-3 hover:text-fg sm:self-center"
 >
 <X className="h-3.5 w-3.5" aria-hidden /> No mostrar otra vez
 </button>
 </CardContent>
 </Card>
 );
}
