// Transporte común para LAN y relay (ADR-0001 §2.7).
// Reglas:
// - Todas las llamadas llevan `x-sync-secret` (fail-closed en el servidor).
// - El cursor solo avanza por los eventos que el receptor confirmó
//   (appliedEventIds ∪ skippedEventIds), en orden, y se detiene en el primer
//   evento fallido o no confirmado.
// - Nunca se avanza por `max(syncVersion)` del lote a ciegas.

import { eventKeyOf, type SyncLogEntry } from "@/lib/sync-engine";
import { getLocalBaseUrl } from "@/lib/sync-utils";

export interface PushAck {
  appliedEventIds?: string[];
  skippedEventIds?: string[];
  failed?: { eventId: string; error: string }[];
  failedEventIds?: string[];
}

export interface CursorAdvance {
  /** Última syncVersion confirmada (0 si no se confirmó nada). */
  cursor: number;
  /** Eventos confirmados (aplicados o saltados). */
  confirmed: number;
  /** Eventos fallidos o no confirmados. */
  failed: number;
}

/** Avanza el cursor por el prefijo contiguo de eventos confirmados. */
export function advanceCursorFromAck(changes: SyncLogEntry[], ack: PushAck | null | undefined): CursorAdvance {
  // Respuesta legacy (servidor <= 0.9.74): no hay listas. Se conserva el
  // comportamiento anterior (avanzar al máximo) para no romper la convivencia.
  if (!ack || (!Array.isArray(ack.appliedEventIds) && !Array.isArray(ack.skippedEventIds))) {
    const maxVersion = changes.reduce((m, c) => Math.max(m, Number(c.syncVersion) || 0), 0);
    return { cursor: maxVersion, confirmed: changes.length, failed: 0 };
  }

  const ok = new Set<string>([...(ack.appliedEventIds ?? []), ...(ack.skippedEventIds ?? [])]);
  const failed = new Set<string>([
    ...(ack.failedEventIds ?? []),
    ...((ack.failed ?? []).map((f) => f.eventId)),
  ]);

  let cursor = 0;
  let confirmed = 0;
  for (const c of changes) {
    const key = eventKeyOf(c);
    if (failed.has(key) || !ok.has(key)) break; // se detiene en el primero no confirmado
    cursor = Number(c.syncVersion);
    confirmed++;
  }
  return { cursor, confirmed, failed: failed.size };
}

/** Secreto local obligatorio; sin él la sincronización no arranca. */
export function requireLocalSyncSecret(): string {
  const secret = (process.env.SYNC_SECRET ?? "").trim();
  if (!secret) {
    throw new Error("SYNC_SECRET no configurado en este equipo: la sincronización está deshabilitada");
  }
  return secret;
}

function authHeaders(secret: string): Record<string, string> {
  return { "Content-Type": "application/json", "x-sync-secret": secret };
}

export async function localPushChanges(changes: SyncLogEntry[], secret: string): Promise<PushAck> {
  const res = await fetch(`${getLocalBaseUrl()}/api/sync/push`, {
    method: "POST",
    headers: authHeaders(secret),
    body: JSON.stringify({ deviceId: "peer", changes }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(`Push local fallo (${res.status}): ${data?.error || res.statusText}`);
  }
  return (await res.json()) as PushAck;
}

export async function localPullPage(
  since: number,
  secret: string,
  limit = 500
): Promise<{ changes: SyncLogEntry[]; hasMore: boolean }> {
  const res = await fetch(`${getLocalBaseUrl()}/api/sync/pull`, {
    method: "POST",
    headers: authHeaders(secret),
    body: JSON.stringify({ deviceId: "self", since, limit }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(`Pull local fallo (${res.status}): ${data?.error || res.statusText}`);
  }
  const data = (await res.json()) as { changes?: SyncLogEntry[]; hasMore?: boolean };
  const changes = data.changes ?? [];
  return { changes, hasMore: Boolean(data.hasMore ?? changes.length === limit) };
}

export async function ackLocalEventIds(eventIds: string[], secret: string): Promise<void> {
  if (eventIds.length === 0) return;
  await fetch(`${getLocalBaseUrl()}/api/sync/ack`, {
    method: "POST",
    headers: authHeaders(secret),
    body: JSON.stringify({ deviceId: "self", eventIds }),
  }).catch(() => undefined);
}
