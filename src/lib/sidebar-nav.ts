// Fuente única de los enlaces que aparecen en la barra lateral.
// La usa Sidebar.tsx para pintarlos y sidebar-prefs.ts para saber qué ventanas
// se pueden ocultar desde "Mi cuenta" (antes se ofrecían ventanas que no
// existían en la barra: /vencimientos, /importar, /sync, y faltaba WhatsApp).

export type SidebarGroup = 'operacion' | 'administracion';

export interface SidebarLinkDef {
  href: string;
  label: string;
  group: SidebarGroup;
}

export const SIDEBAR_LINKS: SidebarLinkDef[] = [
  { href: '/', label: 'Dashboard', group: 'operacion' },
  { href: '/pos', label: 'POS (Punto de Venta)', group: 'operacion' },
  { href: '/products', label: 'Productos', group: 'operacion' },
  { href: '/customers', label: 'Clientes', group: 'operacion' },
  { href: '/calendar', label: 'Calendario', group: 'operacion' },
  { href: '/suppliers', label: 'Proveedores y dptos.', group: 'operacion' },
  { href: '/payment-methods', label: 'Métodos de Pago', group: 'operacion' },
  { href: '/sales', label: 'Ventas', group: 'operacion' },
  { href: '/orders', label: 'Pedidos', group: 'operacion' },
  { href: '/reports', label: 'Reportes', group: 'operacion' },
  { href: '/users', label: 'Usuarios', group: 'administracion' },
  { href: '/taxes', label: 'Impuestos', group: 'administracion' },
  { href: '/audit', label: 'Registro de Auditoría', group: 'administracion' },
  { href: '/admin', label: 'Administración', group: 'administracion' },
  { href: '/admin/whatsapp', label: 'WhatsApp', group: 'administracion' },
  { href: '/rentabilidad', label: 'Rentabilidad', group: 'administracion' },
  { href: '/automatizaciones', label: 'Automatizaciones', group: 'administracion' },
  { href: '/mensajes', label: 'Mensajes y anuncios', group: 'administracion' },
];

export const SIDEBAR_LINK_HREFS: ReadonlySet<string> = new Set(SIDEBAR_LINKS.map((l) => l.href));
