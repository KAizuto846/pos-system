'use client';

import { useState, useEffect } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import Sidebar from '@/components/layout/Sidebar';
import Header from '@/components/layout/Header';
import DeliveryNoticeBanner from '@/components/DeliveryNoticeBanner';
import StockAlertBanner from '@/components/StockAlertBanner';
import CashOpeningModal from "@/components/CashOpeningModal";
import GlobalShortcuts from "@/components/GlobalShortcuts";
import AgentBubble from "@/components/AgentBubble";
import ReminderStack from "@/components/ReminderStack";
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { useWindowAccess } from '@/hooks/useWindowAccess';
import { isWindowAllowed } from '@/lib/window-access';

function DashboardLayoutContent({ children }: { children: React.ReactNode }) {
 const { data: session, status } = useSession();
 const router = useRouter();
 const pathname = usePathname();
 const [sidebarOpen, setSidebarOpen] = useState(false);
  const { allowed: cashierWindows, loading: windowsLoading } = useWindowAccess();
 // Bloqueo de la app mientras el usuario debe registrar la apertura de caja.
 const [cashLocked, setCashLocked] = useState(false);

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login');
      return;
    }

    // Acceso por ventana: ADMIN siempre; CASHIER/HELPER según la lista que
  // configuró el administrador (con las reglas duras del HELPER).
  if (status === 'authenticated') {
    if (windowsLoading) return;
    if (!isWindowAllowed(session?.user?.role, pathname, cashierWindows)) {
      router.push('/');
    }
  }
}, [status, router, session, pathname, cashierWindows, windowsLoading]);

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <div className="space-y-4 text-center">
          <Skeleton className="mx-auto h-12 w-12 rounded-full bg-ink-800" />
          <Skeleton className="mx-auto h-4 w-48 bg-ink-800" />
        </div>
      </div>
    );
  }

  if (!session?.user) {
    return null;
  }

  return (
    <div className="flex min-h-screen min-w-0 bg-canvas">
    <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
    <div className="flex min-w-0 flex-1 flex-col">
        <Header
          title="POS System"
          onMenuClick={() => setSidebarOpen(true)}
        />
        <DeliveryNoticeBanner />
        <StockAlertBanner />
        <main
          className={cn(
            "flex-1 overflow-y-auto p-4 lg:p-6",
            cashLocked && "pointer-events-none select-none opacity-40"
          )}
          aria-hidden={cashLocked || undefined}
        >
          {children}
        </main>
        </div>
        <CashOpeningModal onRequiredChange={setCashLocked} />
        <GlobalShortcuts isAdmin={session?.user?.role === "ADMIN"} />
 <ReminderStack />
        <AgentBubble />
        </div>
        );
        }

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <DashboardLayoutContent>{children}</DashboardLayoutContent>;
}
