// Ventanas visibles para el cajero: una sola fuente para Sidebar, layout,
// paleta de comandos y el panel de Administración. El ADMIN siempre ve todo;
// el HELPER conserva sus reglas duras (sin inventario, pedidos ni proveedores).

export interface WindowDef {
  href: string;
  label: string;
  /** Marcada por defecto para CASHIER (reproduce el comportamiento previo). */
  defaultOn: boolean;
  /** El HELPER nunca entra, aunque esté marcada. */
  helperBlocked?: boolean;
  /** Ruta de administración: no puede marcarse como ventana de cajero. */
  neverCashier?: boolean;
}

export const WINDOWS: WindowDef[] = [
  { href: '/', label: 'Dashboard', defaultOn: true },
  { href: '/pos', label: 'POS (Punto de Venta)', defaultOn: true },
  { href: '/products', label: 'Productos', defaultOn: true, helperBlocked: true },
  { href: '/customers', label: 'Clientes', defaultOn: true },
  { href: '/calendar', label: 'Calendario', defaultOn: true },
 { href: '/suppliers', label: 'Proveedores y departamentos', defaultOn: true, helperBlocked: true },
  { href: '/payment-methods', label: 'Métodos de Pago', defaultOn: false, neverCashier: true },
  { href: '/sales', label: 'Ventas', defaultOn: true },
  { href: '/vencimientos', label: 'Vencimientos', defaultOn: true },
  { href: '/orders', label: 'Pedidos', defaultOn: true, helperBlocked: true },
  { href: '/reports', label: 'Reportes', defaultOn: false },
  { href: '/users', label: 'Usuarios', defaultOn: false, neverCashier: true },
  { href: '/taxes', label: 'Impuestos', defaultOn: false, neverCashier: true },
  { href: '/audit', label: 'Auditoría', defaultOn: false, neverCashier: true },
  { href: '/importar', label: 'Importar datos', defaultOn: false, neverCashier: true },
  { href: '/sync', label: 'Sincronización', defaultOn: false, neverCashier: true },
  { href: '/automatizaciones', label: 'Automatizaciones', defaultOn: false, neverCashier: true },
  { href: '/mensajes', label: 'Mensajes y anuncios', defaultOn: false, neverCashier: true },
  { href: '/rentabilidad', label: 'Rentabilidad', defaultOn: false, neverCashier: true },
  { href: '/admin', label: 'Administración', defaultOn: false, neverCashier: true },
 { href: '/admin/whatsapp', label: 'WhatsApp', defaultOn: false, neverCashier: true },
];

export const DEFAULT_CASHIER_WINDOWS: string[] = WINDOWS.filter((w) => w.defaultOn).map((w) => w.href);

/** Ventanas que siempre puede abrir cualquier sesión (cuenta y configuración personal). */
export const ALWAYS_ALLOWED = ['/account', '/settings', '/login', '/register'];

function matchesPath(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(href + '/');
}

/** Limpia una lista recibida del cliente: solo rutas conocidas. */
export function sanitizeCashierWindows(input: unknown): string[] {
  if (!Array.isArray(input)) return [...DEFAULT_CASHIER_WINDOWS];
  const valid = new Set(WINDOWS.map((w) => w.href));
  const out = new Set<string>();
  const neverCashier = new Set(WINDOWS.filter((w) => w.neverCashier).map((w) => w.href));
  for (const raw of input) {
    const href = typeof raw === 'string' ? raw.trim() : '';
    if (valid.has(href) && !neverCashier.has(href)) out.add(href);
  }
  return WINDOWS.filter((w) => out.has(w.href)).map((w) => w.href);
}

/** ¿Puede este rol abrir esta ruta con la lista de ventanas del cajero? */
export function isWindowAllowed(role: string | undefined, pathname: string, cashierWindows: string[]): boolean {
 // /departments ahora es una pestaña dentro de /suppliers (misma ventana).
 const p = pathname === '/departments' || pathname.startsWith('/departments/') ? '/suppliers' : pathname;
  if (!role || role === 'ADMIN') return true;
  if (ALWAYS_ALLOWED.some((x) => matchesPath(p, x))) return true;
  const def = WINDOWS.find((w) => matchesPath(p, w.href));
  const href = def?.href;
  if (!href) return false;
  if (role === 'HELPER') {
    if (href === '/products' || href === '/orders' || href === '/suppliers') return false;
    // El ayudante solo tiene ventanas de operación (nunca admin).
    if (def.neverCashier) return false;
    return cashierWindows.includes(href);
  }
  // CASHIER
  if (def.neverCashier) return false;
  return cashierWindows.includes(href);
}

/** Enlaces del cajero en el sidebar (para filtrar la lista de enlaces). */
export function cashierVisibleHrefs(role: string | undefined, cashierWindows: string[]): Set<string> {
  const set = new Set<string>();
  for (const w of WINDOWS) {
    if (isWindowAllowed(role, w.href, cashierWindows)) set.add(w.href);
  }
  return set;
}
