// Atajos y paleta de comandos (DISENO-MEJORAS-13 §13) — tabla única.
// La hoja «?» y la paleta se alimentan de aquí: un solo lugar que cambiar.

export interface ShortcutDef {
  keys: string;
  label: string;
  group: 'general' | 'navegacion' | 'pos';
}

export const SHORTCUTS: ShortcutDef[] = [
  { keys: 'Ctrl + K', label: 'Abrir la paleta de comandos', group: 'general' },
  { keys: '?', label: 'Ver esta hoja de atajos', group: 'general' },
  { keys: 'Esc', label: 'Cerrar diálogo o panel', group: 'general' },
  { keys: 'G luego P', label: 'Ir a POS', group: 'navegacion' },
  { keys: 'G luego I', label: 'Ir a Inventario', group: 'navegacion' },
  { keys: 'G luego V', label: 'Ir a Ventas', group: 'navegacion' },
  { keys: 'G luego C', label: 'Ir a Clientes', group: 'navegacion' },
  { keys: 'G luego O', label: 'Ir a Pedidos', group: 'navegacion' },
  { keys: 'G luego A', label: 'Ir a Calendario', group: 'navegacion' },
  { keys: 'G luego R', label: 'Ir a Reportes', group: 'navegacion' },
  { keys: 'G luego F', label: 'Ir a Finanzas', group: 'navegacion' },
  { keys: 'G luego T', label: 'Ir a Rentabilidad', group: 'navegacion' },
  { keys: 'F2', label: 'Enfocar la búsqueda de productos (POS)', group: 'pos' },
 { keys: '↑ / ↓', label: 'Mover la selección en los resultados (POS)', group: 'pos' },
 { keys: 'Enter', label: 'Agregar el producto seleccionado (POS)', group: 'pos' },
 { keys: 'F3', label: 'Cobrar la venta (POS)', group: 'pos' },
 { keys: 'F4', label: 'Enfocar el cliente (POS)', group: 'pos' },
 { keys: 'F5', label: 'Escanear la huella del cliente (POS)', group: 'pos' },
 { keys: 'N', label: 'Empezar una venta nueva (POS)', group: 'pos' },
 { keys: 'Supr', label: 'Quitar la línea seleccionada (POS)', group: 'pos' },
 { keys: '+ / −', label: 'Subir o bajar la cantidad de la línea seleccionada (POS)', group: 'pos' },
 { keys: 'Esc', label: 'Limpiar la búsqueda del POS', group: 'pos' },
];

/** Títulos legibles de cada ventana para el encabezado y la pestaña. */
export const WINDOW_TITLES: Record<string, string> = {
 '/': 'Dashboard',
 '/pos': 'POS (Punto de Venta)',
 '/products': 'Inventario',
 '/customers': 'Clientes',
 '/calendar': 'Calendario',
 '/suppliers': 'Proveedores',
 '/departments': 'Departamentos',
 '/payment-methods': 'Métodos de pago',
 '/sales': 'Historial de ventas',
 '/orders': 'Pedidos a proveedores',
 '/reports': 'Reportes',
 '/finance': 'Finanzas',
 '/rentabilidad': 'Rentabilidad',
 '/users': 'Usuarios',
 '/taxes': 'Impuestos',
 '/audit': 'Registro de auditoría',
 '/admin': 'Administración',
 '/admin/whatsapp': 'WhatsApp',
 '/admin/ia': 'Administración',
 '/niveles': 'Administración',
 '/descuentos': 'Administración',
 '/importar': 'Datos: respaldos, importar y exportar',
 '/sync': 'Sincronización',
 '/automatizaciones': 'Automatizaciones',
 '/mensajes': 'Mensajes y anuncios',
 '/vencimientos': 'Vencimientos',
 '/account': 'Mi cuenta',
 '/settings': 'Configuración',
};

/** Nombre de la ventana según la ruta (coincidencia exacta o prefijo más largo). */
export function titleForPath(pathname: string | null | undefined): string | null {
 if (!pathname) return null;
 const clean = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname || '/';
 if (WINDOW_TITLES[clean]) return WINDOW_TITLES[clean];
 let best: string | null = null;
 for (const key of Object.keys(WINDOW_TITLES)) {
 if (key !== '/' && clean.startsWith(key + '/')) {
 if (!best || key.length > best.length) best = key;
 }
 }
 return best ? WINDOW_TITLES[best] : null;
}

export interface NavPage {
  href: string;
  label: string;
  letter: string;
  /** Roles que no pueden abrirla (CASHIER/HELPER) ven el atajo bloqueado. */
  adminOnly?: boolean;
}

export const NAV_PAGES: NavPage[] = [
  { href: '/pos', label: 'POS (Punto de Venta)', letter: 'P' },
  { href: '/products', label: 'Inventario', letter: 'I' },
  { href: '/sales', label: 'Ventas', letter: 'V' },
  { href: '/customers', label: 'Clientes', letter: 'C' },
  { href: '/orders', label: 'Pedidos', letter: 'O' },
  { href: '/calendar', label: 'Calendario', letter: 'A' },
  { href: '/reports', label: 'Reportes', letter: 'R', adminOnly: true },
  { href: '/finance', label: 'Finanzas', letter: 'F', adminOnly: true },
  { href: '/rentabilidad', label: 'Rentabilidad', letter: 'T', adminOnly: true },
 ];

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

/**
 * Regla de oro: los atajos no disparan mientras se escribe en un campo, salvo
 * los que llevan Ctrl/Alt/Meta (esos sí, p. ej. Ctrl+K).
 */
export function isEditableTarget(target: unknown): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: string; isContentEditable?: boolean };
  if (el.isContentEditable) return true;
  return typeof el.tagName === 'string' && EDITABLE_TAGS.has(el.tagName.toUpperCase());
}

/** ¿El evento es «Ctrl+K» (o Cmd+K en Mac)? */
export function isPaletteShortcut(e: { key?: string; ctrlKey?: boolean; metaKey?: boolean }): boolean {
  return Boolean((e.ctrlKey || e.metaKey) && (e.key || '').toLowerCase() === 'k');
}

/** Letra de navegación «G luego X» → página, o null si no existe. */
export function pageForLetter(letter: string, canSeeAdminPages: boolean): NavPage | null {
  const page = NAV_PAGES.find((p) => p.letter.toLowerCase() === letter.toLowerCase());
  if (!page) return null;
  if (page.adminOnly && !canSeeAdminPages) return null;
  return page;
}

export interface CommandItem {
  id: string;
  label: string;
  hint?: string;
  href?: string;
}

/**
 * Búsqueda difusa simple: todas las letras de la consulta deben aparecer en
 * orden. Devuelve null si no coincide; menor puntaje = mejor coincidencia.
 */
export function fuzzyScore(query: string, text: string): number | null {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  const t = text.toLowerCase();
  let qi = 0;
  let score = 0;
  let lastIndex = -1;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      score += lastIndex < 0 ? ti : ti - lastIndex;
      lastIndex = ti;
      qi++;
    }
  }
  if (qi < q.length) return null;
  // Preferir coincidencias al inicio o que empiecen con la consulta.
  if (t.startsWith(q)) score -= 20;
  return score;
}

export function filterCommands<T extends { label: string; hint?: string }>(query: string, items: T[]): T[] {
  const scored: Array<{ item: T; score: number }> = [];
  for (const item of items) {
    const byLabel = fuzzyScore(query, item.label);
    const byHint = item.hint ? fuzzyScore(query, item.hint) : null;
    const scores = [byLabel, byHint].filter((s): s is number => s !== null);
    if (scores.length === 0) continue;
    scored.push({ item, score: Math.min(...scores) });
  }
  return scored.sort((a, b) => a.score - b.score).map((s) => s.item);
}
