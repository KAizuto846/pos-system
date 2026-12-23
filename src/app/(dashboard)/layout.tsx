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
import { ConfirmProvider } from '@/components/ui/confirm-dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { useWindowAccess } from '@/hooks/useWindowAccess';
import { isWindowAllowed } from '@/lib/window-access';

/** G5: esqueleto del armazón (sidebar + header + contenido) en vez de pantalla vacía. */
function ShellSkeleton() {
 return (
 <div className="flex min-h-screen min-w-0 bg-canvas" aria-busy="true" aria-label="Cargando la aplicación">
 <div className="hidden w-64 shrink-0 border-r border-line bg-surface-2 p-4 lg:block">
 <div className="mb-6 flex items-center gap-3">
 <Skeleton className="h-9 w-9 rounded-lg" />
 <Skeleton className="h-4 w-28" />
 </div>
 <div className="space-y-2">
 {Array.from({ length: 8 }).map((_, i) => (
 <Skeleton key={i} className="h-8 w-full rounded-lg" />
 ))}
 </div>
 </div>
 <div className="flex min-w-0 flex-1 flex-col">
 <div className="flex h-16 items-center justify-between border-b border-line bg-surface px-6">
 <Skeleton className="h-5 w-40" />
 <Skeleton className="h-8 w-24 rounded-full" />
 </div>
 <div className="flex-1 space-y-4 p-6">
 <Skeleton className="h-7 w-56" />
 <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
 {Array.from({ length: 4 }).map((_, i) => (
 <Skeleton key={i} className="h-24 w-full rounded-xl" />
 ))}
 </div>
 <Skeleton className="h-64 w-full rounded-xl" />
 </div>
 </div>
 </div>
 );
}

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
 return <ShellSkeleton />;
 }

 if (!session?.user) {
 return null;
 }

 return (
 <ConfirmProvider>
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
 <GlobalShortcuts isAdmin={session?.user?.role === "ADMIN"} role={session?.user?.role} />
 <ReminderStack />
 <AgentBubble />
 </div>
 </ConfirmProvider>
 );
}

export default function DashboardLayout({
 children,
}: {
 children: React.ReactNode;
}) {
 return <DashboardLayoutContent>{children}</DashboardLayoutContent>;
}
