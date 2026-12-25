'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { Menu } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { SyncStatusBadge } from '@/components/SyncStatusBadge';
import NoticeCenter from '@/components/NoticeCenter';
import { useBusiness } from '@/hooks/useBusiness';
import { titleForPath } from '@/lib/shortcuts';

interface HeaderProps {
  title: string;
  onMenuClick: () => void;
}

export default function Header({ title, onMenuClick }: HeaderProps) {
  const { data: session } = useSession();
  const business = useBusiness();
  const pathname = usePathname();
  const user = session?.user;
  // G5: el <h1> dice en qué ventana estás; el negocio pasa a texto secundario.
  const windowTitle = titleForPath(pathname) || title;
  const businessName = business.businessName || '';

  useEffect(() => {
    document.title = businessName ? `${windowTitle} · ${businessName}` : windowTitle;
  }, [windowTitle, businessName]);

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-line bg-surface px-3 sm:px-4 xl:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <Button
          variant="ghost"
          size="icon"
          className="text-fg-muted hover:text-fg md:hidden"
          onClick={onMenuClick}
          aria-label="Abrir el menú"
        >
          <Menu className="h-5 w-5" />
        </Button>
        <div className="min-w-0">
          <h1 className="truncate text-body font-semibold tracking-tight text-fg sm:text-title">{windowTitle}</h1>
          {businessName && (
            <p className="hidden truncate text-small text-fg-subtle sm:block">{businessName}</p>
          )}
        </div>
        <div className="hidden sm:block">
          <SyncStatusBadge />
        </div>
      </div>

      {user && (
        <div className="flex items-center gap-3">
          {user.avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={user.avatar}
              alt="Foto de perfil"
              className="h-8 w-8 rounded-full object-cover ring-1 ring-line"
            />
          ) : (
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/15 text-sm font-semibold text-primary">
              {(user.name || 'U').trim().charAt(0).toUpperCase()}
            </span>
          )}
          <span className="hidden text-sm text-fg-muted sm:inline">{user.name}</span>
          <Badge
            variant={user.role === 'ADMIN' ? 'default' : 'secondary'}
           
          >
            {user.role === 'ADMIN' ? 'Admin' : user.role === 'HELPER' ? 'Ayudante' : 'Cajero'}
          </Badge>
        </div>
      )}
    </header>
  );
}
