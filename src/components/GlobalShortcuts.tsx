'use client';

// Atajos globales + paleta de comandos (DISENO-MEJORAS-13 §13).
// - Ctrl/Cmd+K abre la paleta (también dentro de inputs, como en editores).
// - G y luego una letra navega a la ventana.
// - «?» abre la hoja de atajos.
// Los atajos de una sola tecla se ignoran al escribir en un campo.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Search } from 'lucide-react';
import {
  SHORTCUTS,
  NAV_PAGES,
  isEditableTarget,
  isPaletteShortcut,
  pageForLetter,
  filterCommands,
} from '@/lib/shortcuts';
import { useWindowAccess } from '@/hooks/useWindowAccess';
import { isWindowAllowed } from '@/lib/window-access';

const RECENT_KEY = 'pos.commandPalette.recent';

export default function GlobalShortcuts({ isAdmin, role }: { isAdmin: boolean; role?: string }) {
 const router = useRouter();
 const { allowed: cashierWindows } = useWindowAccess();
 const effectiveRole = role ?? (isAdmin ? 'ADMIN' : 'CASHIER');
 const canOpen = useCallback((href: string) => isWindowAllowed(effectiveRole, href, cashierWindows), [effectiveRole, cashierWindows]);
  const [open, setOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);
 const [apiResults, setApiResults] = useState<Array<{ id: string; label: string; hint: string; href: string }>>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const gAt = useRef(0);

  const commands = useMemo(() => {
 const nav = NAV_PAGES
 .filter((p) => (!p.adminOnly || isAdmin) && isWindowAllowed(effectiveRole, p.href, cashierWindows))
 .map((p) => ({ id: p.href, label: p.label, hint: p.href, href: p.href }));
 const actions = [
 { id: 'action:new-sale', label: 'Nueva venta', hint: 'POS', href: '/pos?nueva=1', admin: false, window: '/pos' },
 { id: 'action:new-customer', label: 'Nuevo cliente', hint: 'Clientes', href: '/customers?nuevo=1', admin: false, window: '/customers' },
 { id: 'action:new-product', label: 'Nuevo producto', hint: 'Inventario', href: '/products?nuevo=1', admin: true, window: '/products' },
 { id: 'action:sales', label: 'Ventas de hoy', hint: 'Historial', href: '/sales', admin: false, window: '/sales' },
 { id: 'action:admin', label: 'Abrir Administración', hint: 'Configuración', href: '/admin', admin: true, window: '/admin' },
 { id: 'action:export-inventory', label: 'Exportar inventario (CSV)', hint: 'Descargar', href: '/api/products/export?format=csv', admin: true, window: '' },
 ]
 .filter((a) => (!a.admin || isAdmin) && (!a.window || isWindowAllowed(effectiveRole, a.window, cashierWindows)))
 .map((a) => ({ id: a.id, label: a.label, hint: a.hint, href: a.href }));
 return [...nav, ...actions];
 }, [isAdmin, effectiveRole, cashierWindows]);

  const results = useMemo(() => {
    const base = query.trim()
      ? filterCommands(query, commands)
      : [...commands].sort((a, b) => {
          const ra = recent.indexOf(a.id);
          const rb = recent.indexOf(b.id);
          if (ra === -1 && rb === -1) return 0;
          if (ra === -1) return 1;
          if (rb === -1) return -1;
          return ra - rb;
        });
 const merged = query.trim() ? [...base.slice(0, 8), ...apiResults] : base.slice(0, 12);
 return merged;
  }, [query, commands, recent, apiResults]);

 useEffect(() => {
 const q = query.trim();
 if (!open || q.length < 2 || !canOpen('/products')) { setApiResults([]); return; }
 let cancelled = false;
 const timer = setTimeout(async () => {
 try {
 const [pr, cr] = await Promise.all([
 fetch(`/api/products?q=${encodeURIComponent(q)}&view=pos&limit=5`).then((r) => r.ok ? r.json() : Promise.resolve({})),
 canOpen('/customers') ? fetch(`/api/customers?q=${encodeURIComponent(q)}&limit=5`).then((r) => r.ok ? r.json() : Promise.resolve({})) : Promise.resolve({}),
 ]);
 if (cancelled) return;
 const products = (pr.products || []).map((p: { id: number; name: string; price: number; stock: number }) => ({
 id: `product:${p.id}`, label: p.name, hint: `$${Number(p.price).toFixed(2)} · ${p.stock} pz`, href: `/products?q=${encodeURIComponent(p.name)}`,
 }));
 const customers = (cr.customers || []).map((c: { id: number; name: string; phone?: string }) => ({
 id: `customer:${c.id}`, label: c.name, hint: c.phone || 'Cliente', href: `/customers?q=${encodeURIComponent(c.name)}`,
 }));
 setApiResults([...products, ...customers]); setActive(0);
 } catch { if (!cancelled) setApiResults([]); }
 }, 200);
 return () => { cancelled = true; clearTimeout(timer); };
 }, [query, open, canOpen]);

  const closeAll = useCallback(() => {
    setOpen(false);
    setHelpOpen(false);
    setQuery('');
    setActive(0);
  }, []);

  const go = useCallback(
    (href: string, id: string) => {
      try {
        const next = [id, ...recent.filter((r) => r !== id)].slice(0, 5);
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
        setRecent(next);
      } catch {
        // localStorage puede estar bloqueado; no es crítico
      }
      closeAll();
      router.push(href);
    },
    [recent, router, closeAll]
  );

  useEffect(() => {
    try {
      const raw = localStorage.getItem(RECENT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setRecent(parsed.filter((x): x is string => typeof x === 'string'));
      }
    } catch {
      // ignora
    }
  }, []);

  useEffect(() => {
    if (open) {
      // el foco va al buscador al abrir
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isPaletteShortcut(e)) {
        e.preventDefault();
        setHelpOpen(false);
        setQuery('');
        setActive(0);
        setOpen((v) => !v);
        return;
      }
      if (e.key === 'Escape') {
        if (open || helpOpen) {
          e.preventDefault();
          closeAll();
        }
        return;
      }
      // A partir de aquí solo atajos de una tecla: nada dentro de campos.
      if (isEditableTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === '?' && !open) {
        e.preventDefault();
        setHelpOpen(true);
        return;
      }

      if (e.key.toLowerCase() === 'g') {
        gAt.current = Date.now();
        return;
      }

      if (gAt.current && Date.now() - gAt.current < 1500) {
        const page = pageForLetter(e.key, isAdmin);
         gAt.current = 0;
         if (page && canOpen(page.href)) {
          e.preventDefault();
          closeAll();
          router.push(page.href);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, helpOpen, isAdmin, router, closeAll, canOpen]);

  if (!open && !helpOpen) return null;

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-[120] flex items-start justify-center bg-black/60 p-4 pt-[12vh]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeAll();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Paleta de comandos"
            className="w-full max-w-lg overflow-hidden rounded-xl border border-line bg-surface shadow-2xl"
          >
            <div className="flex items-center gap-2 border-b border-line px-4 py-3">
              <Search className="h-4 w-4 shrink-0 text-fg-subtle" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActive((a) => Math.min(results.length - 1, a + 1));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActive((a) => Math.max(0, a - 1));
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    const item = results[active];
                    if (item?.href) go(item.href, item.id);
                  }
                }}
                placeholder="Ir a una ventana, ejecutar o buscar producto/cliente…"
                aria-label="Buscar ventana o acción"
                className="w-full bg-transparent text-body text-fg outline-none placeholder:text-fg-subtle"
              />
              <kbd className="hidden rounded border border-line px-1.5 py-0.5 text-caption text-fg-subtle sm:block">Esc</kbd>
            </div>
            <ul className="max-h-[50vh] overflow-y-auto py-1" role="listbox" aria-label="Resultados">
              {results.length === 0 ? (
                <li className="px-4 py-6 text-center text-body text-fg-muted">Sin resultados</li>
              ) : (
                results.map((item, index) => (
                  <li key={item.id} role="option" aria-selected={index === active}>
                    <button
                      type="button"
                      onMouseEnter={() => setActive(index)}
                      onClick={() => item.href && go(item.href, item.id)}
                      className={`flex w-full items-center justify-between gap-3 px-4 py-2 text-left text-body ${
                        index === active ? 'bg-brand-strong/15 text-fg' : 'text-fg-muted hover:bg-surface-2'
                      }`}
                    >
                      <span className="truncate">{item.label}</span>
                      <span className="shrink-0 font-mono text-small text-fg-subtle">{item.hint}</span>
                    </button>
                  </li>
                ))
              )}
            </ul>
            <div className="border-t border-line px-4 py-2 text-small text-fg-subtle">
              ↑↓ moverse · Enter abrir · Ctrl+K o Esc cerrar · «?» para ver todos los atajos
            </div>
          </div>
        </div>
      )}

      {helpOpen && (
        <div
          className="fixed inset-0 z-[120] flex items-start justify-center bg-black/60 p-4 pt-[12vh]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeAll();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Atajos de teclado"
            className="w-full max-w-md overflow-hidden rounded-xl border border-line bg-surface shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <p className="text-body font-semibold text-fg">Atajos de teclado</p>
              <button type="button" onClick={closeAll} className="text-small text-fg-muted hover:text-fg">
                Cerrar
              </button>
            </div>
            <ul className="max-h-[60vh] divide-y divide-line overflow-y-auto">
              {SHORTCUTS.map((s) => (
                <li key={s.keys} className="flex items-center justify-between gap-3 px-4 py-2 text-body">
                  <span className="text-fg-muted">{s.label}</span>
                  <kbd className="shrink-0 rounded border border-line px-1.5 py-0.5 font-mono text-small text-fg">
                    {s.keys}
                  </kbd>
                </li>
              ))}
            </ul>
            <div className="border-t border-line px-4 py-2 text-small text-fg-subtle">
              Los atajos de una tecla no se activan mientras escribes en un campo.
            </div>
          </div>
        </div>
      )}
    </>
  );
}
