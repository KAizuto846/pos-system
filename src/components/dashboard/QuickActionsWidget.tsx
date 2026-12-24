'use client';

// Widget "Accesos rápidos": atajos a las acciones más usadas. Respeta las
// ventanas permitidas para el rol (un cajero sin Productos no ve ese atajo).

import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { CalendarPlus, Package, ShoppingCart, UserRound, Zap } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useWindowAccess } from '@/hooks/useWindowAccess';
import { cashierVisibleHrefs } from '@/lib/window-access';

const ACTIONS = [
 { href: '/pos?nueva=1', label: 'Nueva venta', hint: 'Abrir el POS listo para cobrar', icon: ShoppingCart },
 { href: '/products?nuevo=1', label: 'Nuevo producto', hint: 'Agregar al inventario', icon: Package },
 { href: '/customers?nuevo=1', label: 'Nuevo cliente', hint: 'Registrar cliente', icon: UserRound },
 { href: '/calendar', label: 'Agendar tarea', hint: 'Calendario y recordatorios', icon: CalendarPlus },
];

export default function QuickActionsWidget() {
 const { data: session } = useSession();
 const { allowed } = useWindowAccess();
 const role = session?.user?.role;
 const visible = role === 'ADMIN' ? null : cashierVisibleHrefs(role, allowed);
 const actions = ACTIONS.filter((a) => !visible || visible.has(a.href.split('?')[0]));
 if (actions.length === 0) return null;

 return (
 <Card className="border-line bg-surface shadow-card">
 <CardHeader className="pb-3">
 <CardTitle className="flex items-center gap-2 text-body font-medium text-fg">
 <Zap className="h-4 w-4 text-brand-strong" aria-hidden />
 Accesos rápidos
 </CardTitle>
 </CardHeader>
 <CardContent>
 <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
 {actions.map((a) => {
 const Icon = a.icon;
 return (
 <Link
 key={a.href}
 href={a.href}
 className="group flex items-center gap-2.5 rounded-xl border border-line bg-surface-2 px-3 py-2.5 transition-colors hover:bg-surface-3"
 >
 <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-strong/10 text-brand-strong">
 <Icon className="h-4 w-4" aria-hidden />
 </span>
 <span className="min-w-0">
 <span className="block truncate text-small font-medium text-fg">{a.label}</span>
 <span className="block truncate text-caption text-fg-subtle">{a.hint}</span>
 </span>
 </Link>
 );
 })}
 </div>
 </CardContent>
 </Card>
 );
}
