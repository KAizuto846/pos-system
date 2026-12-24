import { Suspense } from 'react';
import SuppliersTabs from './suppliers-tabs';

// Una sola ventana para Proveedores y Departamentos, con pestañas tipo
// píldora. La pestaña se refleja en ?tab=departments para poder enlazarla.
export default function SuppliersPage() {
  return (
    <Suspense fallback={null}>
      <SuppliersTabs />
    </Suspense>
  );
}
