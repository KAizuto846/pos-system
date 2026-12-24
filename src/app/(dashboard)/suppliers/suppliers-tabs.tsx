'use client';

import { useCallback } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Building2, Truck } from 'lucide-react';
import { PillTabs } from '@/components/ui/pill-tabs';
import SuppliersContent from './suppliers-content';
import DepartmentsContent from '../departments/departments-content';

type TabId = 'suppliers' | 'departments';

export default function SuppliersTabs() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab: TabId = searchParams.get('tab') === 'departments' ? 'departments' : 'suppliers';

  const setTab = useCallback(
    (next: TabId) => {
      const params = new URLSearchParams(searchParams.toString());
      if (next === 'departments') params.set('tab', 'departments');
      else params.delete('tab');
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3">
        <div>
          <h2 className="text-h1 font-semibold tracking-tight text-fg">Proveedores y departamentos</h2>
          <p className="mt-1 text-body text-fg-muted">
            {tab === 'departments'
              ? 'Departamentos del catálogo para clasificar productos y reportes.'
              : 'Proveedores con su teléfono de WhatsApp y días de visita.'}
          </p>
        </div>
        <PillTabs<TabId>
          ariaLabel="Secciones de proveedores y departamentos"
          items={[
            { id: 'suppliers', label: 'Proveedores', icon: Truck },
            { id: 'departments', label: 'Departamentos', icon: Building2 },
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>
      {tab === 'departments' ? <DepartmentsContent /> : <SuppliersContent />}
    </div>
  );
}
