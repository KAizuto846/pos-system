import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createTestDb, seedBasicCatalog, type TestDb } from "../helpers/test-db";

// BACKUP-01 / P0-REC-01: respaldo v2 con checksum, cifrado opcional, preview
// obligatorio, respaldo previo automático y restore verificado sobre una base
// aislada.

const h = vi.hoisted(() => ({
  client: null as unknown,
  session: { user: { id: "1", role: "ADMIN", name: "Admin Prueba" } } as {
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
  listBackupFiles,
  previewBackup,
  restoreFromBackup,
  runBackup,
} from "@/lib/backup";
import { GET as backupGET, POST as backupPOST } from "@/app/api/backup/route";

describe("contrato: backup y restauración", () => {
  let db: TestDb;
  let seed: Awaited<ReturnType<typeof seedBasicCatalog>>;
  const savedEnv = { key: process.env.BACKUP_ENCRYPTION_KEY, data: process.env.POS_USER_DATA };
  let tmpRoot: string;
  let folderA: string;
  let folderB: string;

  beforeAll(async () => {
    db = createTestDb("helios-backup");
    h.client = db.prisma;
    seed = await seedBasicCatalog(db.prisma);
    h.session = { user: { id: String(seed.admin.id), role: "ADMIN", name: seed.admin.name } };
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "helios-backup-files-"));
    folderA = path.join(tmpRoot, "a");
    folderB = path.join(tmpRoot, "b");
    fs.mkdirSync(folderA, { recursive: true });
    fs.mkdirSync(folderB, { recursive: true });
    process.env.POS_USER_DATA = tmpRoot;
    delete process.env.BACKUP_ENCRYPTION_KEY;
  });

  afterAll(async () => {
    if (savedEnv.key === undefined) delete process.env.BACKUP_ENCRYPTION_KEY;
    else process.env.BACKUP_ENCRYPTION_KEY = savedEnv.key;
    if (savedEnv.data === undefined) delete process.env.POS_USER_DATA;
    else process.env.POS_USER_DATA = savedEnv.data;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    await db.cleanup();
  });

  beforeEach(async () => {
    delete process.env.BACKUP_ENCRYPTION_KEY;
    for (const f of fs.readdirSync(folderA)) fs.rmSync(path.join(folderA, f));
    for (const f of fs.readdirSync(folderB)) fs.rmSync(path.join(folderB, f));
  });

  async function backupConfig(folder: string) {
    return {
      enabled: false,
      intervalHours: 24,
      retentionDays: 30,
      folder,
      cloud: { provider: "none" as const, path: "" },
    };
  }

  it("respaldo v2 plano: checksum válido, sin tablas de sesión/tokens, conteos correctos", async () => {
    // Una sesión (transitoria) no debe viajar al respaldo.
    await db.prisma.session.create({
      data: { sessionToken: "tok-prueba", userId: seed.user.id, expires: new Date(Date.now() + 3600000) },
    });

    const res = await runBackup(await backupConfig(folderA), { persistState: false });
    expect(res.ok).toBe(true);
    expect(res.encrypted).toBe(false);
    expect(res.file?.startsWith(folderA)).toBe(true);
    expect(res.file?.endsWith(".json")).toBe(true);

    const raw = JSON.parse(fs.readFileSync(res.file!, "utf8"));
    expect(raw.app).toBe("pos-system");
    expect(raw.backupVersion).toBe("2.0");
    expect(raw.encrypted).toBe(false);
    expect(raw.checksum).toBe(res.checksum);
    expect(raw.data.product.length).toBe(2);
    expect(raw.data.session).toBeUndefined();
    expect(raw.data.account).toBeUndefined();
    expect(raw.data.syncLog).toBeUndefined();
    expect(raw.data.verificationToken).toBeUndefined();

    const preview = previewBackup(res.file!);
    expect(preview.ok).toBe(true);
    expect(preview.encrypted).toBe(false);
    expect(preview.checksumValid).toBe(true);
    expect(preview.counts?.product).toBe(2);
    expect(preview.counts?.user).toBe(2);

    expect(listBackupFiles(folderA).map((f) => f.name)).toContain(path.basename(res.file!));
  });

  it("respaldo cifrado AES-256-GCM: no expone datos, requiere clave y detecta clave incorrecta", async () => {
    process.env.BACKUP_ENCRYPTION_KEY = "clave-de-prueba-larga-y-secreta";
    const res = await runBackup(await backupConfig(folderA), { persistState: false });
    expect(res.ok).toBe(true);
    expect(res.encrypted).toBe(true);

    const raw = fs.readFileSync(res.file!, "utf8");
    expect(raw).not.toContain("Producto Prueba");
    const parsed = JSON.parse(raw);
    expect(parsed.data).toBeUndefined();
    expect(parsed.cipher?.algorithm).toBe("aes-256-gcm");
    expect(parsed.cipher?.ciphertext).toBeTruthy();

    const preview = previewBackup(res.file!);
    expect(preview.ok).toBe(true);
    expect(preview.encrypted).toBe(true);
    expect(preview.checksumValid).toBe(true);

    // Sin clave → error claro, no revienta.
    delete process.env.BACKUP_ENCRYPTION_KEY;
    const noKey = previewBackup(res.file!);
    expect(noKey.ok).toBe(false);
    expect(String(noKey.error)).toContain("BACKUP_ENCRYPTION_KEY");

    // Clave incorrecta → error de autenticación.
    process.env.BACKUP_ENCRYPTION_KEY = "otra-clave-totalmente-distinta";
    const wrongKey = previewBackup(res.file!);
    expect(wrongKey.ok).toBe(false);
    expect(String(wrongKey.error)).toMatch(/clave incorrecta|alterado/i);
  });

  it("detecta alteración del contenido (checksum) y del ciphertext (GCM)", async () => {
    process.env.BACKUP_ENCRYPTION_KEY = "clave-de-prueba-larga-y-secreta";
    const res = await runBackup(await backupConfig(folderA), { persistState: false });
    const parsed = JSON.parse(fs.readFileSync(res.file!, "utf8"));

    // Alterar plaintext de un respaldo plano.
    delete process.env.BACKUP_ENCRYPTION_KEY;
    const plain = await runBackup(await backupConfig(folderB), { persistState: false });
    const plainJson = JSON.parse(fs.readFileSync(plain.file!, "utf8"));
    plainJson.data.product[0].name = "ALTERADO";
    fs.writeFileSync(plain.file!, JSON.stringify(plainJson));
    const alteredPreview = previewBackup(plain.file!);
    expect(alteredPreview.ok).toBe(true);
    expect(alteredPreview.checksumValid).toBe(false);
    const restoreRes = await restoreFromBackup(plain.file!, { preRestoreBackup: false });
    expect(restoreRes.ok).toBe(false);
    expect(String(restoreRes.error)).toContain("checksum");

    // Alterar ciphertext de un respaldo cifrado → GCM falla.
    process.env.BACKUP_ENCRYPTION_KEY = "clave-de-prueba-larga-y-secreta";
    const bytes = Buffer.from(parsed.cipher.ciphertext, "base64");
    bytes[0] = bytes[0] ^ 0xff;
    parsed.cipher.ciphertext = bytes.toString("base64");
    fs.writeFileSync(res.file!, JSON.stringify(parsed));
    const badEnc = previewBackup(res.file!);
    expect(badEnc.ok).toBe(false);
  });

  it("restore: respaldo previo automático, restaura datos y elimina lo posterior", async () => {
    const cfg = await backupConfig(folderA);
    const backup = await runBackup(cfg, { persistState: true });
    expect(backup.ok).toBe(true);

    // Mutar la BD: borrar producto 2 y crear uno nuevo.
    await db.prisma.product.delete({ where: { id: seed.product2.id } });
    await db.prisma.product.create({ data: { name: "Creado despues", price: 5, stock: 1 } });
    expect(await db.prisma.product.count()).toBe(2);
    expect(await db.prisma.product.findFirst({ where: { name: "Creado despues" } })).not.toBeNull();

    const restored = await restoreFromBackup(backup.file!, { preRestoreBackup: true });
    expect(restored.ok).toBe(true);
    expect(restored.preRestoreFile).toBeTruthy();
    expect(fs.existsSync(restored.preRestoreFile!)).toBe(true);
    // El respaldo previo refleja el estado ANTES de restaurar (incluye "Creado despues").
    const pre = JSON.parse(fs.readFileSync(restored.preRestoreFile!, "utf8"));
    const preProductNames = (pre.data.product as Array<{ name: string }>).map((p) => p.name);
    expect(preProductNames).toContain("Creado despues");

    expect(restored.restored?.product).toBe(2);
    expect(await db.prisma.product.count()).toBe(2);
    expect(await db.prisma.product.findFirst({ where: { name: "Creado despues" } })).toBeNull();
    expect(await db.prisma.product.findUnique({ where: { id: seed.product2.id } })).not.toBeNull();

    // La configuración de backups se conserva tras el restore.
    const cfgAfter = await db.prisma.appSetting.findUnique({ where: { key: "backupConfig" } });
    expect(cfgAfter).not.toBeNull();
  });

  it("rutas /api/backup: preview y restore exigen checksum y confirmación RESTAURAR", async () => {
    const cfg = await backupConfig(folderA);
    const backup = await runBackup(cfg);
    // La config guardada apunta a folderA.
    expect(backup.ok).toBe(true);
    const name = path.basename(backup.file!);

    const req = (body: unknown) =>
      new Request("http://localhost:3000/api/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

    const previewRes = await backupPOST(req({ action: "preview", file: name }));
    expect(previewRes.status).toBe(200);
    const previewBody = await previewRes.json();
    expect(previewBody.preview.ok).toBe(true);
    const checksum = previewBody.preview.checksum;
    expect(checksum).toBeTruthy();

    // Restore sin checksum → 400.
    const noChecksum = await backupPOST(req({ action: "restore", file: name, confirm: "RESTAURAR" }));
    expect(noChecksum.status).toBe(400);

    // Restore con todo → 200 y respaldo previo.
    const okRes = await backupPOST(req({ action: "restore", file: name, confirm: "RESTAURAR", checksum }));
    expect(okRes.status).toBe(200);
    const okBody = await okRes.json();
    expect(okBody.ok).toBe(true);
    expect(okBody.preRestoreFile).toBeTruthy();

    // Nombre inválido → 400 (sin path traversal).
    const badName = await backupPOST(req({ action: "preview", file: "../secreto.json" }));
    expect(badName.status).toBe(400);

    // GET requiere admin (lista archivos y config).
    const getRes = await backupGET(new Request("http://localhost:3000/api/backup"));
    expect(getRes.status).toBe(200);
    const getBody = await getRes.json();
    expect(Array.isArray(getBody.files)).toBe(true);
  });
});
