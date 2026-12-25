// LAN Sync - sincronizacion P2P con dispositivos de la red local (server-side).
// Mismo protocolo que el sync de electron/main.js: por cada peer descubierto
// hace pull (cambios del peer -> servidor local) y push (cambios locales -> peer).
// Corre dentro del proceso Next.js, asi funciona en web y en escritorio.
//
// ADR-0001: todas las llamadas llevan x-sync-secret, el cursor avanza solo por
// eventos confirmados (ACK por eventId) y el pull/push se pagina hasta agotar.

import { getDiscoveredServers, getPersistedPeers, isLocalLanAddress, type DiscoveredServer } from "@/lib/lan-discovery";
import { getLocalBaseUrl, resolveServerDeviceId } from "@/lib/sync-utils";
import { prisma } from "@/lib/prisma";
import type { SyncLogEntry } from "@/lib/sync-engine";
import {
  advanceCursorFromAck,
  ackLocalEventIds,
  localPullPage,
  localPushChanges,
  requireLocalSyncSecret,
  type PushAck,
} from "@/lib/sync-transport";

const MAX_CHANGES = 500;
const MAX_PAGES = 100;
const SYNC_INTERVAL_MS = 5000;

// Cursors por peer (persistidos en AppSetting para sobrevivir reinicios)
function cursorKey(peerUrl: string, dir: "pullSince" | "pushSince"): string {
  return `lan${dir[0].toUpperCase()}${dir.slice(1)}:${peerUrl}`;
}

async function getCursor(key: string): Promise<number> {
  try {
    const row = await prisma.appSetting.findUnique({ where: { key } });
    return Number(row?.value) || 0;
  } catch {
    return 0;
  }
}

async function setCursor(key: string, value: number) {
  try {
    await prisma.appSetting.upsert({
      where: { key },
      create: { key, value: String(value) },
      update: { value: String(value) },
    });
  } catch (e) {
    console.error("[lan] Cursor persist error:", e instanceof Error ? e.message : e);
  }
}

export interface LanPeerResult {
  peer: string;
  name: string;
  ok: boolean;
  pulled: number;
  pushed: number;
  error: string | null;
}

export interface LanSyncResult {
  at: string;
  peers: number;
  results: LanPeerResult[];
}

let syncInProgress = false;

// Excluir peers que son este mismo equipo
function isSelf(server: DiscoveredServer, myDeviceId: string): boolean {
  if (isLocalLanAddress(server.ip)) return true;
  if (server.deviceId && server.deviceId === myDeviceId) return true;
  return false;
}

async function peerPull(
  peerUrl: string,
  secret: string,
  deviceId: string,
  since: number
): Promise<{ changes: SyncLogEntry[]; hasMore: boolean; deviceId?: string }> {
  const res = await fetch(`http://${peerUrl}/api/sync/pull`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-sync-secret": secret },
    body: JSON.stringify({ deviceId, since, limit: MAX_CHANGES }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(`Pull del peer respondió ${res.status}: ${data?.error || res.statusText}`);
  }
  const data = await res.json();
  const changes = (data?.changes ?? []) as SyncLogEntry[];
  return { changes, hasMore: Boolean(data?.hasMore ?? changes.length === MAX_CHANGES), deviceId: data?.deviceId };
}

async function peerPush(
  peerUrl: string,
  secret: string,
  deviceId: string,
  changes: SyncLogEntry[]
): Promise<PushAck> {
  const res = await fetch(`http://${peerUrl}/api/sync/push`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-sync-secret": secret },
    body: JSON.stringify({ deviceId, changes }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(`Push al peer respondió ${res.status}: ${data?.error || res.statusText}`);
  }
  return (await res.json()) as PushAck;
}

async function syncWithPeer(peerUrl: string, myDeviceId: string, localSecret: string): Promise<LanPeerResult> {
  let pulled = 0;
  let pushed = 0;
  try {
    // 1) Pull: traer cambios del peer y aplicarlos en el servidor local.
    let pullCursor = await getCursor(cursorKey(peerUrl, "pullSince"));
    for (let page = 0; page < MAX_PAGES; page++) {
      const { changes, hasMore, deviceId } = await peerPull(peerUrl, localSecret, myDeviceId, pullCursor);
      if (changes.length === 0) break;
      const normalized = changes.map((c) => ({ ...c, synced: false })) as SyncLogEntry[];
      const ack = await localPushChanges(normalized, localSecret);
      const adv = advanceCursorFromAck(normalized, ack);
      pulled += adv.confirmed;
      if (adv.confirmed === 0) break;
      pullCursor = adv.cursor;
      await setCursor(cursorKey(peerUrl, "pullSince"), pullCursor);
      if (!hasMore || adv.confirmed < changes.length) break;
      void deviceId;
    }

    // 2) Push: subir cambios locales al peer.
    let pushCursor = await getCursor(cursorKey(peerUrl, "pushSince"));
    for (let page = 0; page < MAX_PAGES; page++) {
      const { changes, hasMore } = await localPullPage(pushCursor, localSecret, MAX_CHANGES);
      if (changes.length === 0) break;
      const ack = await peerPush(peerUrl, localSecret, myDeviceId, changes);
      const adv = advanceCursorFromAck(changes, ack);
      pushed += adv.confirmed;
      if (adv.confirmed === 0) break;
      pushCursor = adv.cursor;
      await setCursor(cursorKey(peerUrl, "pushSince"), pushCursor);
      await ackLocalEventIds(
        changes.slice(0, adv.confirmed).map((c) => c.eventId).filter((x): x is string => Boolean(x)),
        localSecret
      );
      if (!hasMore || adv.confirmed < changes.length) break;
    }

    return { peer: peerUrl, name: "", ok: true, pulled, pushed, error: null };
  } catch (e) {
    return { peer: peerUrl, name: "", ok: false, pulled, pushed, error: e instanceof Error ? e.message : "Peer offline" };
  }
}

export async function runLanSync(): Promise<LanSyncResult> {
  if (syncInProgress) {
    return { at: new Date().toISOString(), peers: 0, results: [] };
  }
  syncInProgress = true;
  try {
    const localSecret = requireLocalSyncSecret();
    const myDeviceId = await resolveServerDeviceId();
    // En modo standalone el trigger puede correr en un worker separado del
    // proceso que escucha UDP, asi que si la memoria esta vacia se usan los
    // peers persistidos en la DB.
    let peers = getDiscoveredServers().filter((s) => !isSelf(s, myDeviceId));
    if (peers.length === 0) {
      const persisted = await getPersistedPeers();
      peers = persisted.filter((s) => !isSelf(s as DiscoveredServer, myDeviceId)) as DiscoveredServer[];
    }
    const results: LanPeerResult[] = [];
    for (const server of peers) {
      const peerUrl = `${server.ip}:${server.port}`;
      const res = await syncWithPeer(peerUrl, myDeviceId, localSecret);
      res.name = server.name || "";
      results.push(res);
    }
    if (results.length > 0) {
      console.log(`[lan] Sync: ${results.length} peer(s), +${results.reduce((a, r) => a + r.pulled, 0)} recibidos, +${results.reduce((a, r) => a + r.pushed, 0)} enviados`);
    }
    return { at: new Date().toISOString(), peers: results.length, results };
  } finally {
    syncInProgress = false;
  }
}

let loopStarted = false;

export function startLanSyncLoop() {
  if (loopStarted) return;
  loopStarted = true;
  setInterval(() => {
    runLanSync().catch((e) => {
      console.error("[lan] Loop error:", e instanceof Error ? e.message : e);
    });
  }, SYNC_INTERVAL_MS);
}
