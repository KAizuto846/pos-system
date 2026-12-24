import { redirect } from 'next/navigation';

// Los departamentos viven ahora como pestaña dentro de /suppliers.
export default function DepartmentsPage() {
  redirect('/suppliers?tab=departments');
}
