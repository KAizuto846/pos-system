'use client';

import { useSession } from 'next-auth/react';
import { Menu } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { SyncStatusBadge } from '@/components/SyncStatusBadge';
import { useBusiness } from '@/hooks/useBusiness';

interface HeaderProps {
  title: string;
  onMenuClick: () => void;
}

export default function Header({ title, onMenuClick }: HeaderProps) {
  const { data: session } = useSession();
  const business = useBusiness();
  const user = session?.user;
  const pageTitle = business.businessName || title;

  return (
    <header className="flex h-16 items-center justify-between border-b border-line bg-surface px-4 lg:px-6">
    <div className="flex items-center gap-3">
    <Button
    variant="ghost"
    size="icon"
    className="text-fg-muted hover:text-fg lg:hidden"
    onClick={onMenuClick}
    >
    <Menu className="h-5 w-5" />
    </Button>
    <h1 className="text-lg font-semibold text-fg">{pageTitle}</h1>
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
    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/15 text-sm font-bold text-primary">
    {(user.name || 'U').trim().charAt(0).toUpperCase()}
    </span>
    )}
    <span className="text-sm text-fg-muted">{user.name}</span>
    <Badge
    variant={user.role === 'ADMIN' ? 'default' : 'secondary'}
    className="uppercase"
    >
    {user.role === 'ADMIN' ? 'Admin' : user.role === 'HELPER' ? 'Ayudante' : 'Cajero'}
    </Badge>
    </div>
    )}
    </header>
  );
}
