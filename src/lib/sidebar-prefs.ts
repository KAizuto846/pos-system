// Preferencias de la barra lateral: ventanas que el ADMIN oculta de la barra
// y que quedan accesibles desde "Mi cuenta" (sección "Ventanas en Mi cuenta").
// Fuente pura compartida por la API, el hook y la página de cuenta.

import { WINDOWS, ALWAYS_ALLOWED, type WindowDef } from './window-access';

/** Ventanas que se pueden quitar de la barra lateral (todas menos cuenta/config). */
export const HIDEABLE_WINDOWS: WindowDef[] = WINDOWS.filter(
  (w) => !ALWAYS_ALLOWED.includes(w.href)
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
