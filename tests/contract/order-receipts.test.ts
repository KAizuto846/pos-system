import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createTestDb, seedBasicCatalog, type TestDb } from "../helpers/test-db";

// FEAT-01/FEAT-02: ticket de compra (imagen o nota) de la recepción de un
// pedido y elección de imágenes desde la carpeta en la nube configurada.

const h = vi.hoisted(() => ({
  client: null as unknown,
  session: { user: { id: "1", role: "CASHIER", name: "Cajero Prueba" } } as {
    user: { id: string; role: string; name: string };
  } | null,
}));

vi.mock("@/lib/prisma", () => ({
  get prisma() {
    return h.client;
  },
  initializePrisma: async () => {},
}));

vi.mock("@/lib/auth", () => ({
  auth: async () => h.session,
}));

vi.mock("@/lib/audit", () => ({
  logAudit: async () => {},
  getClientIp: () => "127.0.0.1",
}));

import {
  decodeReceiptDataUrl,
  listCloudImages,
  readCloudImage,
  resolveCloudRelative,
} from "@/lib/order-receipts";
import { saveBackupConfig } from "@/lib/backup";
import {
  GET as receiptGET,
  POST as receiptPOST,
  DELETE as receiptDELETE,
} from "@/app/api/orders/[id]/receipt/route";
import { GET as cloudGET } from "@/app/api/cloud/files/route";

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);
const PNG_DATA_URL = `data:image/png;base64,${PNG_1X1.toString("base64")}`;

describe("FEAT-01: ticket de compra / nota de la recepción", () => {
  let db: TestDb;
  let seed: Awaited<ReturnType<typeof seedBasicCatalog>>;
  let orderId: number;
  let tmpRoot: string;
  let cloudDir: string;
  const savedEnv = { userData: process.env.POS_USER_DATA };

  beforeAll(async () => {
    db = createTestDb("helios-receipts");
    h.client = db.prisma;
    seed = await seedBasicCatalog(db.prisma);
    h.session = { user: { id: String(seed.user.id), role: "CASHIER", name: seed.user.name } };
    const order = await db.prisma.supplierOrder.create({
      data: {
        supplierId: seed.supplier.id,
        items: {
          create: [{ productId: seed.product.id, productName: seed.product.name, quantity: 2 }],
        },
      },
    });
    orderId = order.id;

    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "helios-receipts-files-"));
    process.env.POS_USER_DATA = tmpRoot;
    // Carpeta de nube con imágenes y un archivo que no es imagen
    cloudDir = path.join(tmpRoot, "nube");
    fs.mkdirSync(path.join(cloudDir, "tickets"), { recursive: true });
    fs.writeFileSync(path.join(cloudDir, "tickets", "ticket-uno.png"), PNG_1X1);
    fs.writeFileSync(path.join(cloudDir, "notas.txt"), "no soy imagen");
    await saveBackupConfig({
      enabled: false,
      intervalHours: 24,
      retentionDays: 30,
      folder: path.join(tmpRoot, "backups"),
      cloud: { provider: "gdrive", path: cloudDir },
    });
  });

  afterAll(async () => {
    process.env.POS_USER_DATA = savedEnv.userData;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    await db.cleanup();
  });

  beforeEach(() => {
    h.session = { user: { id: String(seed.user.id), role: "CASHIER", name: seed.user.name } };
  });

  it("valida imágenes por firma mágica y rechaza lo que no es imagen", () => {
    const ok = decodeReceiptDataUrl(PNG_DATA_URL);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.contentType).toBe("image/png");
    expect(decodeReceiptDataUrl("data:text/plain;base64,aG9sYQ==").ok).toBe(false);
    expect(decodeReceiptDataUrl("data:image/png;base64,aG9sYQ==").ok).toBe(false);
    expect(decodeReceiptDataUrl("no-es-dataurl").ok).toBe(false);
  });

  it("resolveCloudRelative bloquea rutas fuera de la carpeta de la nube", () => {
    expect(resolveCloudRelative(cloudDir, "tickets/ticket-uno.png")).toContain("ticket-uno.png");
    expect(resolveCloudRelative(cloudDir, "../secreto.png")).toBeNull();
    expect(resolveCloudRelative(cloudDir, "/etc/passwd")).toBeNull();
    expect(resolveCloudRelative(cloudDir, "tickets/../../fuera.png")).toBeNull();
  });

  it("lista solo imágenes de la carpeta de la nube y lee su contenido", async () => {
    const list = await listCloudImages();
    expect(list.configured).toBe(true);
    expect(list.files.map((f) => f.rel)).toEqual(["tickets/ticket-uno.png"]);

    const img = await readCloudImage("tickets/ticket-uno.png");
    expect(img.ok).toBe(true);
    expect((await readCloudImage("../notas.txt")).ok).toBe(false);
    expect((await readCloudImage("notas.txt")).ok).toBe(false);
    expect((await readCloudImage("tickets/no-existe.png")).ok).toBe(false);
  });

  it("GET /api/cloud/files lista y sirve vista previa solo a usuarios con permiso", async () => {
    const listRes = await cloudGET(new Request("http://localhost/api/cloud/files"));
    expect(listRes.status).toBe(200);
    const body = await listRes.json();
    expect(body.configured).toBe(true);
    expect(body.files.map((f: { rel: string }) => f.rel)).toContain("tickets/ticket-uno.png");

    const prev = await cloudGET(
      new Request("http://localhost/api/cloud/files?preview=tickets/ticket-uno.png")
    );
    expect(prev.status).toBe(200);
    expect(prev.headers.get("content-type")).toBe("image/png");

    const trav = await cloudGET(new Request("http://localhost/api/cloud/files?preview=../../etc/passwd"));
    expect(trav.status).toBe(404);

    h.session = { user: { id: String(seed.user.id), role: "HELPER", name: "Ayudante" } };
    const denied = await cloudGET(new Request("http://localhost/api/cloud/files"));
    expect(denied.status).toBe(403);
    h.session = { user: { id: String(seed.user.id), role: "CASHIER", name: seed.user.name } };
  });

  it("POST guarda la nota de texto y GET devuelve los metadatos", async () => {
    const params = Promise.resolve({ id: String(orderId) });
    const res = await receiptPOST(
      new Request(`http://localhost/api/orders/${orderId}/receipt`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: "Nota: 2 cajas, una dañada" }),
      }),
      { params }
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.note).toBe("Nota: 2 cajas, una dañada");
    expect(data.hasImage).toBe(false);

    const meta = await receiptGET(
      new Request(`http://localhost/api/orders/${orderId}/receipt`),
      { params: Promise.resolve({ id: String(orderId) }) }
    );
    expect(meta.status).toBe(200);
    const metaBody = await meta.json();
    expect(metaBody.note).toBe("Nota: 2 cajas, una dañada");

    const order = await db.prisma.supplierOrder.findUnique({ where: { id: orderId } });
    expect(order?.receiptNote).toBe("Nota: 2 cajas, una dañada");
  });

  it("POST guarda una imagen del dispositivo y GET?image=1 la sirve", async () => {
    const res = await receiptPOST(
      new Request(`http://localhost/api/orders/${orderId}/receipt`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: PNG_DATA_URL }),
      }),
      { params: Promise.resolve({ id: String(orderId) }) }
    );
    expect(res.status).toBe(200);
    expect((await res.json()).hasImage).toBe(true);

    const imgRes = await receiptGET(
      new Request(`http://localhost/api/orders/${orderId}/receipt?image=1`),
      { params: Promise.resolve({ id: String(orderId) }) }
    );
    expect(imgRes.status).toBe(200);
    expect(imgRes.headers.get("content-type")).toBe("image/webp");
    const bytes = Buffer.from(await imgRes.arrayBuffer());
    expect(bytes.length).toBeGreaterThan(0);
  });

  it("POST copia una imagen elegida de la carpeta en la nube", async () => {
    const res = await receiptPOST(
      new Request(`http://localhost/api/orders/${orderId}/receipt`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cloudFile: "tickets/ticket-uno.png" }),
      }),
      { params: Promise.resolve({ id: String(orderId) }) }
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.hasImage).toBe(true);

    const order = await db.prisma.supplierOrder.findUnique({ where: { id: orderId } });
    expect(order?.receiptImagePath).toContain("uploads/order-receipts");
  });

  it("rechaza una imagen de nube fuera de la carpeta o que no es imagen", async () => {
    const res = await receiptPOST(
      new Request(`http://localhost/api/orders/${orderId}/receipt`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cloudFile: "../../etc/passwd" }),
      }),
      { params: Promise.resolve({ id: String(orderId) }) }
    );
    expect(res.status).toBe(400);

    const res2 = await receiptPOST(
      new Request(`http://localhost/api/orders/${orderId}/receipt`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cloudFile: "notas.txt" }),
      }),
      { params: Promise.resolve({ id: String(orderId) }) }
    );
    expect(res2.status).toBe(400);
  });

  it("DELETE limpia imagen y nota; sin sesión responde 401", async () => {
    const res = await receiptDELETE(
      new Request(`http://localhost/api/orders/${orderId}/receipt`, { method: "DELETE" }),
      { params: Promise.resolve({ id: String(orderId) }) }
    );
    expect(res.status).toBe(200);
    const order = await db.prisma.supplierOrder.findUnique({ where: { id: orderId } });
    expect(order?.receiptImagePath).toBeNull();
    expect(order?.receiptNote).toBe("");

    h.session = null;
    const unauth = await receiptGET(
      new Request(`http://localhost/api/orders/${orderId}/receipt`),
      { params: Promise.resolve({ id: String(orderId) }) }
    );
    expect(unauth.status).toBe(401);
  });
});
