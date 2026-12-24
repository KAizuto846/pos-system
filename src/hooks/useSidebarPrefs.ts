'use client';

// Ventanas ocultas de la barra lateral (setting global que configura el ADMIN
// desde "Mi cuenta"). Se cachea en módulo + localStorage para que el sidebar
// pinte el menú al instante y se refresque al guardar cambios.

import { useEffect, useState } from 'react';

const STORAGE_KEY = 'pos.sidebarPrefs.v1';
const STORAGE_TTL_MS = 5 * 60 * 1000;

let cache: string[] | null = null;
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();

function readStored(): string[] | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { hidden?: unknown; at?: unknown };
    if (!Array.isArray(parsed.hidden) || typeof parsed.at !== 'number') return null;
    if (Date.now() - parsed.at > STORAGE_TTL_MS) return null;
    return parsed.hidden.filter((v): v is string => typeof v === 'string');
  } catch {
    return null;
  }
}

function writeStored(hidden: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ hidden, at: Date.now() }));
  } catch {
    // sin almacenamiento: se pide siempre al servidor
  }
}

function notify(): void {
  for (const fn of listeners) {
    try { fn(); } catch { /* noop */ }
  }
}

async function fetchHidden(): Promise<void> {
  if (cache) return;
  if (!inflight) {
    inflight = fetch('/api/sidebar-prefs', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => {
        if (d && Array.isArray(d.hidden)) {
          cache = (d.hidden as unknown[]).filter((v): v is string => typeof v === 'string');
          writeStored(cache);
          notify();
        }
      })
      .catch(() => undefined)
      .finally(() => { inflight = null; });
  }
  await inflight;
}

/** Invalida la caché y notifica a los suscriptores (p. ej. tras guardar). */
export function setSidebarHiddenCache(hidden: string[]): void {
  cache = hidden;
  writeStored(hidden);
  notify();
}

export function invalidateSidebarPrefs(): void {
  cache = null;
  if (typeof window !== 'undefined') {
    try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* noop */ }
  }
  notify();
}

export function useSidebarPrefs(): { hidden: string[]; loading: boolean } {
  const [hidden, setHidden] = useState<string[]>(() => cache ?? readStored() ?? []);
  const [loading, setLoading] = useState<boolean>(() => !(cache ?? readStored()));

  useEffect(() => {
    let alive = true;
    const onChange = () => {
      if (!alive) return;
      setHidden(cache ?? readStored() ?? []);
      setLoading(false);
    };
    listeners.add(onChange);
    void fetchHidden().then(() => {
      if (!alive) return;
      setHidden(cache ?? readStored() ?? []);
      setLoading(false);
    });
    return () => {
      alive = false;
      listeners.delete(onChange);
    };
  }, []);

  return { hidden, loading };
}
