// Preferencias de la barra lateral: ventanas que el ADMIN oculta de la barra
// y que quedan accesibles desde "Mi cuenta" (sección "Ventanas en Mi cuenta").
// Fuente pura compartida por la API, el hook y la página de cuenta.

import { WINDOWS, ALWAYS_ALLOWED, type WindowDef } from './window-access';
import { SIDEBAR_LINK_HREFS } from './sidebar-nav';

/**
 * Ventanas que se pueden quitar de la barra lateral: SOLO las que tienen un
 * enlace real en la barra (SIDEBAR_LINKS, fuente única), menos cuenta/config.
 * Antes se ofrecían /vencimientos, /importar y /sync, que no están en la
 * barra: activarlas no hacía nada y solo ensuciaban "Mi cuenta".
 */
export const HIDEABLE_WINDOWS: WindowDef[] = WINDOWS.filter(
 (w) => !ALWAYS_ALLOWED.includes(w.href) && SIDEBAR_LINK_HREFS.has(w.href)
);

export const SIDEBAR_SETTING_KEY = 'sidebar.hidden';

export function sanitizeHiddenSidebar(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const valid = new Set(HIDEABLE_WINDOWS.map((w) => w.href));
  const out = new Set<string>();
  for (const raw of input) {
    const href = typeof raw === 'string' ? raw.trim() : '';
    if (valid.has(href)) out.add(href);
  }
  // Devolver en el orden del catálogo (estable para la UI).
  return HIDEABLE_WINDOWS.filter((w) => out.has(w.href)).map((w) => w.href);
}
