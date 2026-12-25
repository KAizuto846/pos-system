import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { createTestDb, type TestDb } from "../helpers/test-db";

// Contrato HTTP del protocolo de sync (ADR-0001 §2.7): fail-closed, ACK por
// evento, paginación con hasMore y errores parciales visibles.

const h = vi.hoisted(() => ({ client: null as unknown }));

vi.mock("@/lib/prisma", () => ({
  get prisma() {
    return h.client;
  },
  initializePrisma: async () => {},
}));

import { NextRequest } from "next/server";
import { POST as pushPOST } from "@/app/api/sync/push/route";
import { POST as pullPOST } from "@/app/api/sync/pull/route";
import { POST as ackPOST } from "@/app/api/sync/ack/route";
import { advanceCursorFromAck } from "@/lib/sync-transport";
import { eventKeyOf, type SyncLogEntry } from "@/lib/sync-engine";

const SECRET = "secreto-sync-prueba";

function jsonRequest(url: string, body: unknown, secret?: string | null) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (secret !== null && secret !== undefined) headers["x-sync-secret"] = secret;
  return new NextRequest(url, { method: "POST", headers, body: JSON.stringify(body) });
}

describe("contrato: cursor por ACK", () => {
  const change = (syncVersion: number, eventId?: string): SyncLogEntry => ({
    id: syncVersion,
    deviceId: "device-a",
    operation: "UPDATE",
    entity: "product",
    entityId: 1,
    data: "{}",
    timestamp: new Date().toISOString(),
    synced: false,
    syncVersion,
    eventId: eventId ?? `evt-${syncVersion}`,
  });

  it("avanza solo por el prefijo contiguo confirmado y se detiene en el fallo", () => {
    const changes = [change(10), change(11), change(12)];
    const adv = advanceCursorFromAck(changes, {
      appliedEventIds: ["evt-10", "evt-12"],
      skippedEventIds: ["evt-11"],
      failed: [],
    });
    expect(adv.cursor).toBe(12);
    expect(adv.confirmed).toBe(3);

    const partial = advanceCursorFromAck(changes, {
      appliedEventIds: ["evt-10", "evt-12"],
      skippedEventIds: [],
      failed: [{ eventId: "evt-11", error: "missing-dependency" }],
    });
    // Se detiene antes del 11: el 12 no se da por confirmado en orden.
    expect(partial.cursor).toBe(10);
    expect(partial.confirmed).toBe(1);
    expect(partial.failed).toBe(1);
  });

  it("si el primero falla no avanza el cursor", () => {
    const adv = advanceCursorFromAck([change(5), change(6)], {
      appliedEventIds: [],
      skippedEventIds: [],
      failed: [{ eventId: "evt-5", error: "x" }],
    });
    expect(adv.cursor).toBe(0);
    expect(adv.confirmed).toBe(0);
  });

  it("respuesta legacy sin listas conserva el avance al máximo", () => {
    const adv = advanceCursorFromAck([change(5), change(6)], { appliedEventIds: undefined });
    expect(adv.cursor).toBe(6);
    expect(adv.confirmed).toBe(2);
  });

  it("eventKeyOf deriva una clave estable para eventos legacy", () => {
    const key = eventKeyOf({ deviceId: "d1", syncVersion: 7, entity: "sale", entityId: 3, operation: "CREATE" });
    expect(key).toBe("legacy:d1:7:sale:3:CREATE");
  });
});

describe("contrato: rutas /api/sync", () => {
  let db: TestDb;

  beforeAll(async () => {
    process.env.DEVICE_ID = "device-propio";
    db = createTestDb("helios-sync-http");
    h.client = db.prisma;
  });

  afterAll(async () => {
    await db.cleanup();
  });

  beforeEach(async () => {
    delete process.env.SYNC_SECRET;
    await db.prisma.syncLog.deleteMany();
    await db.prisma.syncAppliedEvent.deleteMany();
  });

  it("fail-closed: sin SYNC_SECRET responde 401 en push, pull y ack", async () => {
    for (const [route, body] of [
      [pushPOST, { deviceId: "device-a", changes: [] }],
      [pullPOST, { deviceId: "device-a", since: 0 }],
      [ackPOST, { deviceId: "device-a", eventIds: ["x"] }],
    ] as const) {
      const res = await route(jsonRequest("http://localhost/api/sync", body, "lo-que-sea"));
      expect(res.status).toBe(401);
      const data = await res.json();
      expect(String(data.detail)).toContain("SYNC_SECRET no configurado");
    }
  });

  it("con secreto: rechaza secreto inválido (401) y acepta el válido", async () => {
    process.env.SYNC_SECRET = SECRET;
    const bad = await pushPOST(jsonRequest("http://localhost/api/sync/push", { deviceId: "device-a", changes: [] }, "malo"));
    expect(bad.status).toBe(401);

    const ok = await pullPOST(jsonRequest("http://localhost/api/sync/pull", { deviceId: "device-a", since: 0 }, SECRET));
    expect(ok.status).toBe(200);
    const data = await ok.json();
    expect(data.changes).toEqual([]);
    expect(data.hasMore).toBe(false);
  });

  it("push válido aplica cambios y devuelve appliedEventIds/skippedEventIds", async () => {
    process.env.SYNC_SECRET = SECRET;
    const change = {
      id: 1,
      eventId: "evt-http-1",
      deviceId: "device-a",
      operation: "UPDATE",
      entity: "product",
      entityId: 1,
      data: JSON.stringify({ name: "X" }),
      timestamp: new Date().toISOString(),
      synced: false,
      syncVersion: 5,
    };
    const res = await pushPOST(
      jsonRequest("http://localhost/api/sync/push", { deviceId: "device-a", changes: [change] }, SECRET)
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    // El producto 1 no existe en esta BD de prueba: el evento falla visible.
    expect(data.success).toBe(false);
    expect(data.failed).toHaveLength(1);
    expect(data.failed[0].eventId).toBe("evt-http-1");
    expect(data.appliedEventIds).toEqual([]);
    // No se marcó como aplicado: se puede reintentar.
    expect(await db.prisma.syncAppliedEvent.count()).toBe(0);
  });

  it("pull pagina por syncVersion y marca hasMore", async () => {
    process.env.SYNC_SECRET = SECRET;
    for (let i = 1; i <= 3; i++) {
      await db.prisma.syncLog.create({
        data: {
          deviceId: "device-propio",
          operation: "UPDATE",
          entity: "product",
          entityId: i,
          data: "{}",
          syncVersion: BigInt(100 + i),
          eventId: `evt-propio-${i}`,
        },
      });
    }
    const page1 = await (await pullPOST(
      jsonRequest("http://localhost/api/sync/pull", { deviceId: "device-a", since: 0, limit: 2 }, SECRET)
    )).json();
    expect(page1.changes).toHaveLength(2);
    expect(page1.hasMore).toBe(true);
    expect(page1.changes.map((c: { eventId: string }) => c.eventId)).toEqual(["evt-propio-1", "evt-propio-2"]);

    const page2 = await (await pullPOST(
      jsonRequest("http://localhost/api/sync/pull", { deviceId: "device-a", since: 102, limit: 2 }, SECRET)
    )).json();
    expect(page2.changes).toHaveLength(1);
    expect(page2.hasMore).toBe(false);
    expect(page2.changes[0].eventId).toBe("evt-propio-3");
  });

  it("ack marca por eventIds y mantiene compatibilidad con ids legacy", async () => {
    process.env.SYNC_SECRET = SECRET;
    const row = await db.prisma.syncLog.create({
      data: {
        deviceId: "device-propio",
        operation: "UPDATE",
        entity: "product",
        entityId: 1,
        data: "{}",
        syncVersion: BigInt(200),
        eventId: "evt-ack-1",
      },
    });
    const ack = await ackPOST(
      jsonRequest("http://localhost/api/sync/ack", { deviceId: "device-a", eventIds: ["evt-ack-1"] }, SECRET)
    );
    expect(ack.status).toBe(200);
    expect((await ack.json()).marked).toBe(1);
    expect((await db.prisma.syncLog.findUnique({ where: { id: row.id } }))?.synced).toBe(true);

    const row2 = await db.prisma.syncLog.create({
      data: {
        deviceId: "device-propio",
        operation: "UPDATE",
        entity: "product",
        entityId: 2,
        data: "{}",
        syncVersion: BigInt(201),
        eventId: "evt-ack-2",
      },
    });
    const ackLegacy = await ackPOST(
      jsonRequest("http://localhost/api/sync/ack", { deviceId: "device-a", ids: [row2.id] }, SECRET)
    );
    expect((await ackLegacy.json()).marked).toBe(1);
    expect((await db.prisma.syncLog.findUnique({ where: { id: row2.id } }))?.synced).toBe(true);
  });
});
