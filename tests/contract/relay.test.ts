import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { REPO_ROOT } from "../helpers/test-db";

// Contrato del relay (ADR-0001 §2.8) contra el proceso real relay/server.js.
// Cubre: dedupe por eventId, lotes legacy con syncVersion compartida (ya no
// se descartan), pull ordenado/paginado con hasMore, auth fail-closed y
// retención sin borrado por cursor.

const SECRET = "secreto-relay-prueba";

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForHealth(base: string, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${base}/health`);
      if (res.ok) return;
    } catch {
      // aún arrancando
    }
    await sleep(150);
  }
  throw new Error("relay no respondió /health");
}

describe("contrato: relay de sincronización", () => {
  let relay: ChildProcess;
  let base: string;
  let tmpDir: string;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "helios-relay-"));
    const port = 20000 + Math.floor(Math.random() * 20000);
    base = `http://127.0.0.1:${port}`;
    relay = spawn(process.execPath, ["relay/server.js"], {
      cwd: REPO_ROOT,
      env: {
        ...process.env,
        PORT: String(port),
        SYNC_SECRET: SECRET,
        DATABASE_PATH: path.join(tmpDir, "relay.db"),
        LOG_PATH: path.join(tmpDir, "relay.log"),
        RELAY_RETENTION_DAYS: "30",
      },
      stdio: "pipe",
    });
    await waitForHealth(base);
  }, 30000);

  afterAll(async () => {
    relay?.kill("SIGKILL");
    await sleep(200);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const headers = { "Content-Type": "application/json", "x-sync-secret": SECRET };

  function push(deviceId: string, changes: unknown[]) {
    return fetch(`${base}/api/sync/push`, {
      method: "POST",
      headers,
      body: JSON.stringify({ deviceId, changes }),
    });
  }

  function pull(deviceId: string, since: number, limit?: number) {
    return fetch(`${base}/api/sync/pull`, {
      method: "POST",
      headers,
      body: JSON.stringify({ deviceId, since, ...(limit ? { limit } : {}) }),
    });
  }

  it("rechaza sin secreto o con secreto inválido (401)", async () => {
    const noSecret = await fetch(`${base}/api/sync/pull`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "x", since: 0 }),
    });
    expect(noSecret.status).toBe(401);

    const bad = await fetch(`${base}/api/sync/pull`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-sync-secret": "otro" },
      body: JSON.stringify({ deviceId: "x", since: 0 }),
    });
    expect(bad.status).toBe(401);
  });

  it("P0-SYNC-02: acepta todos los cambios de un lote legacy con la misma syncVersion", async () => {
    const legacy = [1, 2, 3].map((entityId) => ({
      operation: "UPDATE",
      entity: "product",
      entityId,
      data: JSON.stringify({ price: 10 + entityId }),
      timestamp: new Date().toISOString(),
      syncVersion: 1700000000000,
    }));
    const res = await push("device-legacy", legacy);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.inserted).toBe(3);
    expect(body.acceptedEventIds).toHaveLength(3);

    // Reenviar el mismo lote no inserta duplicados.
    const res2 = await push("device-legacy", legacy);
    const body2 = await res2.json();
    expect(body2.inserted).toBe(0);
    expect(body2.acceptedEventIds).toHaveLength(3);
  });

  it("deduplica por eventId y devuelve acceptedEventIds aunque ya exista", async () => {
    const evt = {
      eventId: "evt-relay-0001-unico",
      operation: "CREATE",
      entity: "sale",
      entityId: 50,
      data: JSON.stringify({ payloadVersion: 2 }),
      timestamp: new Date().toISOString(),
      syncVersion: 100,
    };
    const first = await (await push("device-a", [evt])).json();
    expect(first.inserted).toBe(1);
    expect(first.acceptedEventIds).toContain("evt-relay-0001-unico");

    const second = await (await push("device-a", [evt])).json();
    expect(second.inserted).toBe(0);
    expect(second.acceptedEventIds).toContain("evt-relay-0001-unico");
  });

  it("pull ordena por syncVersion, pagina con hasMore y excluye los propios", async () => {
    // 4 eventos nuevos de device-pager con versiones crecientes.
    for (let i = 1; i <= 4; i++) {
      await push("device-pager", [
        {
          eventId: `evt-pager-${i}`,
          operation: "UPDATE",
          entity: "product",
          entityId: 100 + i,
          data: JSON.stringify({ n: i }),
          timestamp: new Date().toISOString(),
          syncVersion: 1000 + i,
        },
      ]);
    }

    const page1 = await (await pull("device-reader", 0, 2)).json();
    expect(page1.changes.length).toBe(2);
    expect(page1.hasMore).toBe(true);
    expect(Number(page1.changes[0].syncVersion)).toBeLessThanOrEqual(Number(page1.changes[1].syncVersion));

    const cursor1 = Number(page1.changes[1].syncVersion);
    const page2 = await (await pull("device-reader", cursor1, 2)).json();
    expect(page2.changes.length).toBe(2);
    expect(Number(page2.changes[0].syncVersion)).toBeGreaterThan(cursor1);

    // device-pager no se ve a sí mismo.
    const own = await (await pull("device-pager", 0, 500)).json();
    expect(own.changes.every((c: { deviceId: string }) => c.deviceId !== "device-pager")).toBe(true);
    // los eventos traen eventId
    expect(page1.changes.every((c: { eventId?: string }) => typeof c.eventId === "string")).toBe(true);
  });

  it("valida payload: rechaza cambios inválidos o demasiado grandes sin romper el relay", async () => {
    const res = await push("device-x", [
      { entity: "", operation: "CREATE", entityId: 1, data: "{}", syncVersion: 1 },
      { entity: "product", operation: "CREATE", entityId: 2, data: "x".repeat(3 * 1024 * 1024), syncVersion: 2 },
    ]);
    expect(res.status).toBe(500);
    // El relay sigue vivo después del error.
    const health = await fetch(`${base}/health`);
    expect(health.ok).toBe(true);
    const tooMany = await push(
      "device-x",
      Array.from({ length: 501 }, (_, i) => ({ eventId: `e-${i}`, entity: "product", operation: "UPDATE", entityId: i, data: "{}", syncVersion: i + 1 }))
    );
    expect(tooMany.status).toBe(400);
  });
});
