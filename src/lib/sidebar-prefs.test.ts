import { describe, expect, it } from 'vitest';
import { HIDEABLE_WINDOWS, sanitizeHiddenSidebar } from './sidebar-prefs';
import { SIDEBAR_LINKS, SIDEBAR_LINK_HREFS } from './sidebar-nav';

describe('sidebar-prefs · ventanas ocultables', () => {
  it('solo ofrece ventanas que existen en la barra lateral', () => {
    expect(HIDEABLE_WINDOWS.length).toBeGreaterThan(0);
    for (const w of HIDEABLE_WINDOWS) {
      expect(SIDEBAR_LINK_HREFS.has(w.href)).toBe(true);
    }
  });

  it('no ofrece rutas que no están en la barra ni cuenta/config', () => {
    const hrefs = HIDEABLE_WINDOWS.map((w) => w.href);
    for (const h of ['/vencimientos', '/importar', '/sync', '/account', '/settings']) {
      expect(hrefs).not.toContain(h);
    }
  });

  it('incluye WhatsApp del admin (ya está en la barra)', () => {
    expect(SIDEBAR_LINK_HREFS.has('/admin/whatsapp')).toBe(true);
    expect(HIDEABLE_WINDOWS.map((w) => w.href)).toContain('/admin/whatsapp');
  });

  it('sanitizeHiddenSidebar descarta rutas que no son ocultables', () => {
    const out = sanitizeHiddenSidebar(['/vencimientos', '/sync', '/admin/whatsapp', '/inventada', 123]);
    expect(out).toEqual(['/admin/whatsapp']);
  });

  it('catálogo de la barra sin rutas duplicadas', () => {
    const set = new Set(SIDEBAR_LINKS.map((l) => l.href));
    expect(set.size).toBe(SIDEBAR_LINKS.length);
    for (const l of SIDEBAR_LINKS) expect(l.label.trim().length).toBeGreaterThan(0);
  });
});
