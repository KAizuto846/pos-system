'use client';

// Widget "Accesos rápidos": atajos a las acciones más usadas, en lista plana
// (sin tarjetas dentro de la tarjeta). Respeta las ventanas del rol.

import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { CalendarPlus, ChevronRight, Package, ShoppingCart, UserRound, Zap } from 'lucide-react';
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
    <Card className="flex h-full flex-col">
      <CardHeader className="flex flex-row items-center gap-2">
        <CardTitle className="flex items-center gap-2 text-body font-medium text-fg">
          <Zap className="h-4 w-4 text-fg-subtle" aria-hidden />
          Accesos rápidos
        </CardTitle>
      </CardHeader>
      <CardContent className="flex-1 p-0 sm:p-0">
        <ul className="divide-y divide-line/60 border-t border-line/60">
          {actions.map((a) => {
            const Icon = a.icon;
            return (
              <li key={a.href}>
                <Link
                  href={a.href}
                  className="group flex items-center gap-2.5 px-4 py-2.5 transition-colors hover:bg-fg/[0.04] sm:px-5"
                >
                  <Icon className="h-4 w-4 shrink-0 text-fg-subtle group-hover:text-primary" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-small font-medium text-fg">{a.label}</span>
                    <span className="block truncate text-caption text-fg-subtle">{a.hint}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-fg-subtle/70 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
