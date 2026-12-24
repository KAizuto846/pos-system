import { redirect } from 'next/navigation';

// La ventana de Finanzas se retiró del menú; el código y los cálculos se
// conservan en finance-content.tsx para retomarla más adelante.
export default function FinancePage() {
 redirect('/');
}
