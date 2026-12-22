'use client';

// Lista de ventanas visibles para el cajero, compartida por Sidebar, layout y
// paleta. Se pide una vez por sesión y se cachea en el módulo.

import { useEffect, useState } from 'react';
import { DEFAULT_CASHIER_WINDOWS, type WindowDef } from '@/lib/window-access';

export interface WindowAccessState {
  allowed: string[];
  windows: WindowDef[];
  loading: boolean;
}

let cache: { allowed: string[]; windows: WindowDef[] } | null = null;
let inflight: Promise<void> | null = null;

async function fetchAccess(): Promise<void> {
  if (cache) return;
  if (!inflight) {
    inflight = fetch('/api/window-access', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => {
        if (d && Array.isArray(d.allowed)) {
          cache = { allowed: d.allowed as string[], windows: (d.windows ?? []) as WindowDef[] };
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
}

export function useWindowAccess(): WindowAccessState {
  const [state, setState] = useState<WindowAccessState>({
    allowed: cache?.allowed ?? DEFAULT_CASHIER_WINDOWS,
    windows: cache?.windows ?? [],
    loading: !cache,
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
