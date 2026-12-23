'use client';

// Lista de ventanas visibles para el cajero, compartida por Sidebar, layout y
// paleta. Se pide una vez por sesión, se cachea en el módulo y en localStorage
// (TTL corto) para pintar el menú al instante en discos lentos.

import { useEffect, useState } from 'react';
import { DEFAULT_CASHIER_WINDOWS, type WindowDef } from '@/lib/window-access';

export interface WindowAccessState {
  allowed: string[];
  windows: WindowDef[];
  loading: boolean;
}

interface CachedAccess {
  allowed: string[];
  windows: WindowDef[];
}

const STORAGE_KEY = 'pos.windowAccess.v1';
const STORAGE_TTL_MS = 5 * 60 * 1000;

let cache: CachedAccess | null = null;
let inflight: Promise<void> | null = null;

function readStored(): CachedAccess | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { allowed?: unknown; windows?: unknown; at?: unknown };
    if (!Array.isArray(parsed.allowed) || typeof parsed.at !== 'number') return null;
    if (Date.now() - parsed.at > STORAGE_TTL_MS) return null;
    return { allowed: parsed.allowed as string[], windows: (parsed.windows ?? []) as WindowDef[] };
  } catch {
    return null;
  }
}

function writeStored(value: CachedAccess): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...value, at: Date.now() }));
  } catch {
    // sin almacenamiento: se pide siempre al servidor
  }
}

async function fetchAccess(): Promise<void> {
  if (cache) return;
  if (!inflight) {
    inflight = fetch('/api/window-access', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => {
        if (d && Array.isArray(d.allowed)) {
          cache = { allowed: d.allowed as string[], windows: (d.windows ?? []) as WindowDef[] };
          writeStored(cache);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        inflight = null;
      });
  }
  await inflight;
}

export function invalidateWindowAccess(): void {
  cache = null;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // noop
    }
  }
}

export function useWindowAccess(): WindowAccessState {
  const [state, setState] = useState<WindowAccessState>(() => {
    const initial = cache ?? readStored();
    return {
      allowed: initial?.allowed ?? DEFAULT_CASHIER_WINDOWS,
      windows: initial?.windows ?? [],
      loading: !initial,
    };
  });

  useEffect(() => {
    let alive = true;
    void fetchAccess().then(() => {
      if (!alive) return;
      setState({
        allowed: cache?.allowed ?? DEFAULT_CASHIER_WINDOWS,
        windows: cache?.windows ?? [],
        loading: false,
      });
    });
    return () => {
      alive = false;
    };
  }, []);

  return state;
}
