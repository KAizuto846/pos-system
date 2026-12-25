// Relay Sync - Sincronizacion por internet a traves de un relay central
//
// Cuando los dispositivos NO estan en la misma red, cada uno hace pull/push
// contra un relay (servidor en la nube) que funciona como buzon durable.
// ADR-0001: ACK y avance de cursor por evento; paginacion hasta agotar;
// push por lotes verificando los eventos aceptados por el relay.

import { prisma } from "@/lib/prisma";
import type { SyncLogEntry } from "@/lib/sync-engine";
import { resolveServerDeviceId } from "@/lib/sync-utils";
import {
  advanceCursorFromAck,
  ackLocalEventIds,
  localPullPage,
  localPushChanges,
  requireLocalSyncSecret,
  type PushAck,
} from "@/lib/sync-transport";

const KEY_RELAY_URL = "relayUrl";
const KEY_RELAY_SECRET = "relaySecret";
const KEY_RELAY_PULL_SINCE = "relayPullSince";
const KEY_RELAY_PUSH_SINCE = "relayPushSince";
const KEY_RELAY_GAP = "relayLastGap";

const MAX_CHANGES = 500;
const MAX_PAGES = 100;

export interface RelayConfig {
  relayUrl: string;
  syncSecret: string;
}

export interface RelaySyncResult {
  ok: boolean;
  pulled: number;
  pushed: number;
  error: string | null;
  at: string;
  /** Eventos que el receptor no pudo aplicar y se reintentarán. */
  pending?: number;
}

let relaySyncInProgress = false;

function normalizeUrl(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  if (!/^https?:\/\//i.test(trimmed)) return `https://${trimmed}`;
  return trimmed;
}

async function getSetting(key: string): Promise<string> {
  const row = await prisma.appSetting.findUnique({ where: { key } });
  return row?.value ?? "";
}

async function setSetting(key: string, value: string) {
  await prisma.appSetting.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  });
}

// ─── Config ──────────────────────────────────────────────────
export async function getRelayConfig(): Promise<RelayConfig> {
  const [relayUrl, syncSecret] = await Promise.all([
    getSetting(KEY_RELAY_URL),
    getSetting(KEY_RELAY_SECRET),
  ]);
  return { relayUrl: normalizeUrl(relayUrl), syncSecret };
}

export async function saveRelayConfig(url: string, secret: string) {
  await Promise.all([
    setSetting(KEY_RELAY_URL, normalizeUrl(url)),
    setSetting(KEY_RELAY_SECRET, secret.trim()),
  ]);
}

// ─── Conexion ────────────────────────────────────────────────
export async function testRelayConnection(
  url: string,
  secret: string
): Promise<{ ok: boolean; error: string | null; time?: string; storedChanges?: number }> {
  const base = normalizeUrl(url);
  if (!base) return { ok: false, error: "Ingresa la URL del relay" };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(`${base}/health`, {
      headers: secret ? { "x-sync-secret": secret } : {},
      signal: controller.signal,
    });
    if (!res.ok) {
      return { ok: false, error: `El relay respondio ${res.status} (${res.statusText})` };
    }
    const data = await res.json();
    return {
      ok: true,
      error: null,
      time: data?.time,
      storedChanges: data?.storedChanges,
    };
  } catch (e: unknown) {
    const msg = e instanceof Error ? (e.name === "AbortError" ? "Tiempo de espera agotado" : e.message) : "Error de conexion";
    return { ok: false, error: msg };
  } finally {
    clearTimeout(timeout);
  }
}

// ─── Llamadas al relay ───────────────────────────────────────
async function relayPull(
  url: string,
  secret: string,
  deviceId: string,
  since: number,
  limit = MAX_CHANGES
): Promise<{ changes: SyncLogEntry[]; hasMore: boolean }> {
  const res = await fetch(`${url}/api/sync/pull`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-sync-secret": secret },
    body: JSON.stringify({ deviceId, since, limit }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(`El relay respondio ${res.status}: ${data?.error || res.statusText}`);
  }
  const data = await res.json();
  const changes = (data?.changes ?? []) as SyncLogEntry[];
  return { changes, hasMore: Boolean(data?.hasMore ?? changes.length === limit) };
}

async function relayPush(
  url: string,
  secret: string,
  deviceId: string,
  changes: SyncLogEntry[]
): Promise<{ inserted: number; acceptedEventIds?: string[] }> {
  const res = await fetch(`${url}/api/sync/push`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-sync-secret": secret },
    body: JSON.stringify({ deviceId, changes }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(`El relay respondio ${res.status}: ${data?.error || res.statusText}`);
  }
  const data = await res.json();
  return { inserted: Number(data?.inserted ?? 0), acceptedEventIds: data?.acceptedEventIds };
}

function normalizeRelayChanges(changes: SyncLogEntry[]): SyncLogEntry[] {
  return changes.map((c) => ({
    ...c,
    synced: false,
    timestamp: c.timestamp ? new Date(String(c.timestamp)).toISOString() : new Date().toISOString(),
  }));
}

/**
 * Pull paginado del relay + aplicación local + avance de cursor por ACK.
 * Devuelve cuántos eventos se aplicaron/saltaron y cuántos quedaron fallidos.
 */
async function pullFromRelay(
  relayUrl: string,
  relaySecret: string,
  deviceId: string,
  localSecret: string,
  pullSince: number
): Promise<{ pulled: number; pending: number; cursor: number }> {
  let cursor = pullSince;
  let pulled = 0;
  let pending = 0;

  for (let page = 0; page < MAX_PAGES; page++) {
    const { changes, hasMore } = await relayPull(relayUrl, relaySecret, deviceId, cursor);
    if (changes.length === 0) break;

    // Gap visible: si el primer evento recibido salta más allá del cursor + 1,
    // el relay pudo haber purgado eventos antiguos.
    const firstVersion = Number(changes[0].syncVersion) || 0;
    if (cursor > 0 && firstVersion > cursor + 1) {
      await setSetting(KEY_RELAY_GAP, new Date().toISOString());
    }

    const ack: PushAck = await localPushChanges(normalizeRelayChanges(changes), localSecret);
    const adv = advanceCursorFromAck(changes, ack);
    pulled += adv.confirmed;
    pending = changes.length - adv.confirmed;

    if (adv.confirmed === 0) break; // nada confirmado: reintentar en el próximo ciclo
    cursor = adv.cursor;
    await setSetting(KEY_RELAY_PULL_SINCE, String(cursor));
    if (!hasMore || adv.confirmed < changes.length) break;
  }

  return { pulled, pending, cursor };
}

/**
 * Push de cambios locales al relay, paginando y avanzando el cursor solo por
 * los eventos que el relay aceptó (insertados o ya presentes).
 */
async function pushToRelay(
  relayUrl: string,
  relaySecret: string,
  deviceId: string,
  localSecret: string,
  pushSince: number
): Promise<{ pushed: number; cursor: number }> {
  let cursor = pushSince;
  let pushed = 0;

  for (let page = 0; page < MAX_PAGES; page++) {
    const { changes, hasMore } = await localPullPage(cursor, localSecret, MAX_CHANGES);
    if (changes.length === 0) break;

    const result = await relayPush(relayUrl, relaySecret, deviceId, changes);
    // El relay nuevo responde acceptedEventIds; uno viejo solo `inserted`.
    let confirmed = changes.length;
    if (Array.isArray(result.acceptedEventIds)) {
      const accepted = new Set(result.acceptedEventIds);
      confirmed = 0;
      for (const c of changes) {
        const key = c.eventId ?? `legacy:${c.deviceId}:${c.syncVersion}:${c.entity}:${c.entityId}:${c.operation}`;
        if (!accepted.has(key)) break;
        confirmed++;
        cursor = Number(c.syncVersion);
      }
      await ackLocalEventIds(changes.slice(0, confirmed).map((c) => c.eventId).filter((x): x is string => Boolean(x)), localSecret);
    } else {
      cursor = Math.max(...changes.map((c) => Number(c.syncVersion) || 0));
    }
    pushed += confirmed; // eventos confirmados por el relay (insertados o ya presentes)
    await setSetting(KEY_RELAY_PUSH_SINCE, String(cursor));
    if (!hasMore || confirmed < changes.length) break;
  }

  return { pushed, cursor };
}

export async function runRelaySync(): Promise<RelaySyncResult> {
  if (relaySyncInProgress) {
    return { ok: false, pulled: 0, pushed: 0, error: "Sync en progreso", at: new Date().toISOString() };
  }
  relaySyncInProgress = true;
  try {
    const { relayUrl, syncSecret } = await getRelayConfig();
    if (!relayUrl) {
      return { ok: false, pulled: 0, pushed: 0, error: "Relay no configurado", at: new Date().toISOString() };
    }
    // El secreto del relay es el que se configura en el sync; si falta, el
    // servidor local rechaza las llamadas (fail-closed) y aquí se avisa claro.
    if (!syncSecret) {
      return { ok: false, pulled: 0, pushed: 0, error: "Falta el secreto del relay en la configuración de sincronización", at: new Date().toISOString() };
    }
    const localSecret = requireLocalSyncSecret();

    const deviceId = await resolveServerDeviceId();

    // 1) Pull: traer cambios de otros dispositivos desde el relay
    const pullSince = Number(await getSetting(KEY_RELAY_PULL_SINCE)) || 0;
    let pulled = 0;
    let pending = 0;
    try {
      const r = await pullFromRelay(relayUrl, syncSecret, deviceId, localSecret, pullSince);
      pulled = r.pulled;
      pending = r.pending;
    } catch (e) {
      throw new Error(`Pull del relay: ${e instanceof Error ? e.message : e}`);
    }

    // 2) Push: subir mis cambios al relay
    const pushSince = Number(await getSetting(KEY_RELAY_PUSH_SINCE)) || 0;
    let pushed = 0;
    try {
      const r = await pushToRelay(relayUrl, syncSecret, deviceId, localSecret, pushSince);
      pushed = r.pushed;
    } catch (e) {
      throw new Error(`Push al relay: ${e instanceof Error ? e.message : e}`);
    }

    return { ok: true, pulled, pushed, pending, error: null, at: new Date().toISOString() };
  } catch (e) {
    return { ok: false, pulled: 0, pushed: 0, error: e instanceof Error ? e.message : "Error de sync", at: new Date().toISOString() };
  } finally {
    relaySyncInProgress = false;
  }
}
