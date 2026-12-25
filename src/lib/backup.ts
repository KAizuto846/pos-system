// Sistema de respaldos (BACKUP-01 / ADR-0002 §D-09).
//
// Formato v2:
//   { app: "pos-system", backupVersion: "2.0", createdAt, encrypted, checksum,
//     counts, data }                      → plano (sin clave configurada)
//   { ..., encrypted: true, checksum, counts,
//     cipher: { algorithm:"aes-256-gcm", kdf:"scrypt", salt, iv, tag,
//               ciphertext } }             → cifrado autenticado
//
// - `checksum` = SHA-256 del JSON de `data` (los datos en claro). Se verifica
//   al leer, al copiar a la nube y antes de restaurar.
// - Con BACKUP_ENCRYPTION_KEY definida, TODO el documento de datos se cifra
//   con AES-256-GCM (clave derivada con scrypt).
// - Nunca se respaldan tablas de sesión/tokens (session, account,
//   verificationToken) ni el estado interno de sync (sync_log,
//   sync_applied_events, sync_entity_map): tras un restore, el outbox y el
//   mapa de IDs del equipo se conservan.
// - Restore: preview obligatorio, backup previo automático, doble
//   confirmación (la ruta valida RESTAURAR + checksum) y verificación.

import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";
import * as fs from "node:fs";
import * as path from "node:path";
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from "node:crypto";

export interface BackupCloudConfig {
  provider: "none" | "gdrive" | "onedrive" | "dropbox" | "custom";
  path: string;
}

export interface BackupConfig {
  enabled: boolean;
  intervalHours: number;
  retentionDays: number;
  folder: string;
  cloud?: BackupCloudConfig;
  lastRunAt?: string | null;
  lastResult?: string | null;
}

const DEFAULT_CONFIG: BackupConfig = {
  enabled: false,
  intervalHours: 24,
  retentionDays: 30,
  folder: "",
  lastRunAt: null,
  lastResult: null,
};

const ALGO = "aes-256-gcm";
const KDF = "scrypt";

// Tablas que NO se respaldan ni se restauran.
// - Sesiones/tokens: transitorios y sensibles; se regeneran al iniciar sesión.
// - Estado interno de sync: el restore no debe pisar el outbox/mapa del equipo.
const SKIP_MODELS = new Set([
  "syncLog",
  "syncAppliedEvent",
  "syncEntityMap",
  "session",
  "account",
  "verificationToken",
]);

function defaultFolder(): string {
  const userData = process.env.POS_USER_DATA;
  if (userData) return path.join(userData, "backups");
  return path.join(process.cwd(), "backups");
}

export async function getBackupConfig(): Promise<BackupConfig> {
  try {
    const row = await prisma.appSetting.findUnique({ where: { key: "backupConfig" } });
    if (!row) return { ...DEFAULT_CONFIG, folder: defaultFolder() };
    const parsed = JSON.parse(row.value);
    return { ...DEFAULT_CONFIG, ...parsed, folder: parsed.folder || defaultFolder() };
  } catch {
    return { ...DEFAULT_CONFIG, folder: defaultFolder() };
  }
}

export async function saveBackupConfig(cfg: BackupConfig): Promise<BackupConfig> {
  const merged: BackupConfig = {
    ...DEFAULT_CONFIG,
    ...cfg,
    cloud: { provider: "none", path: "", ...(cfg.cloud || {}) },
    folder: cfg.folder || defaultFolder(),
  };
  await prisma.appSetting.upsert({
    where: { key: "backupConfig" },
    create: { key: "backupConfig", value: JSON.stringify(merged) },
    update: { value: JSON.stringify(merged) },
  });
  return merged;
}

// ─── Cifrado autenticado ────────────────────────────────────────────────────
export function backupEncryptionKey(): string | null {
  const key = (process.env.BACKUP_ENCRYPTION_KEY ?? "").trim();
  return key.length > 0 ? key : null;
}

interface CipherBlock {
  algorithm: string;
  kdf: string;
  salt: string;
  iv: string;
  tag: string;
  ciphertext: string;
}

function deriveKey(passphrase: string, salt: Buffer): Buffer {
  return scryptSync(passphrase, salt, 32);
}

function encryptData(data: unknown, passphrase: string): CipherBlock {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGO, deriveKey(passphrase, salt), iv);
  const plaintext = Buffer.from(JSON.stringify(data), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return {
    algorithm: ALGO,
    kdf: KDF,
    salt: salt.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  };
}

function decryptData(block: CipherBlock, passphrase: string): unknown {
  if (block?.algorithm !== ALGO || block?.kdf !== KDF) {
    throw new Error("Formato de cifrado no soportado");
  }
  const salt = Buffer.from(block.salt, "base64");
  const iv = Buffer.from(block.iv, "base64");
  const tag = Buffer.from(block.tag, "base64");
  const decipher = createDecipheriv(ALGO, deriveKey(passphrase, salt), iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(block.ciphertext, "base64")),
    decipher.final(),
  ]);
  return JSON.parse(plaintext.toString("utf8"));
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

// ─── Orden de tablas según llaves foráneas (Prisma DMMF) ───────────────────
// Se calcula una sola vez: referenciadas primero, referenciadoras después.
let cachedModelOrder: string[] | null = null;

export function getModelOrder(): string[] {
  if (cachedModelOrder) return cachedModelOrder;
  const models = Prisma.dmmf.datamodel.models;
  const names = models.map((m) => m.name);
  const nameSet = new Set(names);
  const incoming = new Map<string, Set<string>>();
  const outgoing = new Map<string, Set<string>>();
  for (const name of names) {
    incoming.set(name, new Set());
    outgoing.set(name, new Set());
  }
  for (const model of models) {
    for (const field of model.fields) {
      if (field.kind !== "object") continue;
      const target = field.type;
      if (!nameSet.has(target) || target === model.name) continue;
      // model → target (model depende de target)
      outgoing.get(model.name)!.add(target);
      incoming.get(target)!.add(model.name);
    }
  }
  const order: string[] = [];
  const ready = names.filter((n) => (incoming.get(n)?.size ?? 0) === 0);
  // Cola determinista en el orden del DMMF.
  const remaining = new Set(names);
  while (ready.length > 0) {
    const n = ready.shift()!;
    if (!remaining.has(n)) continue;
    remaining.delete(n);
    order.push(n);
    for (const dep of Array.from(outgoing.get(n) ?? [])) {
      const inc = incoming.get(dep);
      if (!inc) continue;
      inc.delete(n);
      if (inc.size === 0 && remaining.has(dep) && !ready.includes(dep)) ready.push(dep);
    }
  }
  // Ciclos o modelos aislados: se añaden al final en orden del DMMF.
  for (const n of names) if (remaining.has(n)) order.push(n);
  // Claves de delegado de Prisma: "ProductBatch" → "productBatch" (así se
  // llaman las tablas también en los respaldos v1).
  cachedModelOrder = order.map((n) => n.charAt(0).toLowerCase() + n.slice(1));
  return cachedModelOrder;
}

async function dumpAllData(client: unknown): Promise<Record<string, unknown[]>> {
  const db = client as Record<string, { findMany: () => Promise<unknown[]> }>;
  const data: Record<string, unknown[]> = {};
  for (const model of getModelOrder()) {
    if (SKIP_MODELS.has(model)) continue;
    const delegate = db[model];
    if (!delegate || typeof delegate.findMany !== "function") continue;
    const rows = await delegate.findMany();
    if (Array.isArray(rows)) data[model] = rows;
  }
  return data;
}

function cleanOldBackups(folder: string, retentionDays: number): number {
  if (retentionDays <= 0) return 0;
  let removed = 0;
  try {
    const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
    const files = fs.readdirSync(folder).filter((f) => f.startsWith("backup-") && f.endsWith(".json"));
    for (const f of files) {
      const full = path.join(folder, f);
      try {
        const stat = fs.statSync(full);
        if (stat.mtimeMs < cutoff) {
          fs.unlinkSync(full);
          removed++;
        }
      } catch {
        // ignore
      }
    }
  } catch {
    // carpeta no existe todavía
  }
  return removed;
}

interface BackupPayloadFile {
  app?: string;
  backupVersion?: string;
  createdAt?: string;
  encrypted?: boolean;
  checksum?: string;
  counts?: Record<string, number>;
  data?: Record<string, unknown[]>;
  cipher?: CipherBlock;
}

function readBackupFile(filePath: string): {
  ok: boolean;
  file?: BackupPayloadFile;
  data?: Record<string, unknown[]>;
  checksumValid?: boolean;
  encrypted?: boolean;
  error?: string;
} {
  if (!fs.existsSync(filePath)) return { ok: false, error: "Archivo no encontrado" };
  let file: BackupPayloadFile;
  try {
    file = JSON.parse(fs.readFileSync(filePath, "utf8")) as BackupPayloadFile;
  } catch {
    return { ok: false, error: "El archivo no es un respaldo válido (JSON corrupto)" };
  }
  if (file?.app !== "pos-system") {
    return { ok: false, error: "El archivo no es un respaldo de este sistema" };
  }

  const encrypted = Boolean(file.encrypted || file.cipher);
  let data: Record<string, unknown[]> | undefined;
  if (encrypted) {
    if (!file.cipher) return { ok: false, error: "Respaldo cifrado sin bloque de cifrado" };
    const key = backupEncryptionKey();
    if (!key) {
      return { ok: false, error: "El respaldo está cifrado y BACKUP_ENCRYPTION_KEY no está configurada en este equipo" };
    }
    try {
      data = decryptData(file.cipher, key) as Record<string, unknown[]>;
    } catch {
      return { ok: false, error: "No se pudo descifrar el respaldo (clave incorrecta o archivo alterado)" };
    }
  } else {
    data = file.data;
  }
  if (!data || typeof data !== "object") {
    return { ok: false, error: "Respaldo sin datos" };
  }

  // Checksum: v2 lo exige; v1 (legacy) no lo traía.
  let checksumValid = true;
  if (file.checksum) {
    checksumValid = sha256Hex(JSON.stringify(data)) === file.checksum;
  }
  return { ok: true, file, data, checksumValid, encrypted };
}

export interface BackupResult {
  ok: boolean;
  file?: string;
  error?: string;
  encrypted?: boolean;
  checksum?: string;
  counts?: Record<string, number>;
}

// Ejecuta un respaldo completo y verificado.
export async function runBackup(
  cfg?: BackupConfig,
  opts: { persistState?: boolean } = {}
): Promise<BackupResult> {
  const config = cfg || (await getBackupConfig());
  const tryFolders = [config.folder || defaultFolder(), defaultFolder()]
    .filter((f, i, arr) => f && arr.indexOf(f) === i);

  for (const folder of tryFolders) {
    try {
      fs.mkdirSync(folder, { recursive: true });
      // Prueba de escritura real (mkdir puede pasar y la carpeta no aceptar archivos).
      const probe = path.join(folder, `.probe-${process.pid}`);
      fs.writeFileSync(probe, "ok");
      fs.unlinkSync(probe);

      // Snapshot consistente: todas las lecturas en una transacción.
      const data = await prisma.$transaction(async (tx) => dumpAllData(tx), { timeout: 120000 });
      const createdAt = new Date().toISOString();
      const stamp = createdAt.replace(/[:.]/g, "-").slice(0, 19);
      const filename = `backup-${stamp}.json`;
      const fullPath = path.join(folder, filename);

      const counts: Record<string, number> = {};
      for (const [model, rows] of Object.entries(data)) counts[model] = rows.length;
      const checksum = sha256Hex(JSON.stringify(data));
      const passphrase = backupEncryptionKey();

      const payload: BackupPayloadFile = passphrase
        ? {
            app: "pos-system",
            backupVersion: "2.0",
            createdAt,
            encrypted: true,
            checksum,
            counts,
            cipher: encryptData(data, passphrase),
          }
        : {
            app: "pos-system",
            backupVersion: "2.0",
            createdAt,
            encrypted: false,
            checksum,
            counts,
            data,
          };

      fs.writeFileSync(fullPath, JSON.stringify(payload, null, 2), "utf8");

      // Verificación post-escritura: releer, descifrar y comparar checksum.
      const verify = readBackupFile(fullPath);
      if (!verify.ok || !verify.checksumValid) {
        fs.rmSync(fullPath, { force: true });
        throw new Error(`Verificación del respaldo falló: ${verify.error ?? "checksum no coincide"}`);
      }

      const removed = cleanOldBackups(folder, config.retentionDays);

      // Copia a carpeta de nube: se copia y se verifica por checksum.
      let cloudNote = "";
      const cloud = config.cloud && config.cloud.provider !== "none" ? config.cloud : null;
      if (cloud && cloud.path.trim()) {
        try {
          fs.mkdirSync(cloud.path, { recursive: true });
          const cloudTarget = path.join(cloud.path, filename);
          fs.copyFileSync(fullPath, cloudTarget);
          const cloudVerify = readBackupFile(cloudTarget);
          if (!cloudVerify.ok || !cloudVerify.checksumValid) {
            fs.rmSync(cloudTarget, { force: true });
            throw new Error("la copia no pasó la verificación de checksum");
          }
          cloudNote = ` · Nube (${cloud.provider}): copiado y verificado en ${cloudTarget}`;
        } catch (e) {
          cloudNote = ` · Nube (${cloud.provider}): ERROR ${e instanceof Error ? e.message : "desconocido"}`;
        }
      }

      const sizeKb = Math.round(fs.statSync(fullPath).size / 1024);
      const countNote = Object.entries(counts).map(([k, v]) => `${k}:${v}`).join(", ");
      const fallbackNote = folder !== tryFolders[0]
        ? " (carpeta configurada sin acceso — se usó la carpeta por defecto)"
        : "";
      const cleanNote = config.retentionDays <= 0
        ? "Limpieza: conservar siempre (sin borrar)"
        : `Limpieza: ${removed} archivo(s) eliminado(s)`;
      const encNote = passphrase ? "Cifrado AES-256-GCM" : "Plano (sin BACKUP_ENCRYPTION_KEY)";
      const result = `Respaldo OK (${sizeKb} KB) · ${encNote} · checksum ${checksum.slice(0, 12)}… · ${countNote} · ${cleanNote}${fallbackNote}${cloudNote}`;

      if (opts.persistState !== false) {
        await saveBackupConfig({ ...config, lastRunAt: createdAt, lastResult: result });
      }
      return { ok: true, file: fullPath, encrypted: Boolean(passphrase), checksum, counts };
    } catch (e) {
      const isLast = folder === tryFolders[tryFolders.length - 1];
      if (!isLast) continue;
      const error = e instanceof Error ? `${e.message} (ruta: ${folder})` : `Error desconocido (ruta: ${folder})`;
      if (opts.persistState !== false) {
        await saveBackupConfig({ ...config, lastRunAt: new Date().toISOString(), lastResult: `Error: ${error}` });
      }
      return { ok: false, error };
    }
  }
  return { ok: false, error: "Sin carpeta de destino válida" };
}

// Verifica si toca ejecutar el respaldo según la configuración.
export function shouldRunBackup(config: BackupConfig, now = Date.now()): boolean {
  if (!config.enabled) return false;
  if (config.intervalHours <= 0) return false;
  if (!config.lastRunAt) return true;
  const last = new Date(config.lastRunAt).getTime();
  if (Number.isNaN(last)) return true;
  return now - last >= config.intervalHours * 60 * 60 * 1000;
}

// Lista los archivos de respaldo existentes.
export function listBackupFiles(folder?: string): Array<{ name: string; size: number; mtime: string }> {
  const dir = folder || defaultFolder();
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => f.startsWith("backup-") && f.endsWith(".json"))
      .map((f) => {
        const stat = fs.statSync(path.join(dir, f));
        return { name: f, size: stat.size, mtime: stat.mtime.toISOString() };
      })
      .sort((a, b) => b.mtime.localeCompare(a.mtime));
  } catch {
    return [];
  }
}

// ─── Preview y restauración ─────────────────────────────────────────────────

export interface BackupPreview {
  ok: boolean;
  encrypted?: boolean;
  backupVersion?: string;
  createdAt?: string;
  checksum?: string;
  checksumValid?: boolean;
  counts?: Record<string, number>;
  tables?: string[];
  error?: string;
}

/** Inspecciona un respaldo sin tocar la base: fecha, versión, checksum y conteos. */
export function previewBackup(filePath: string): BackupPreview {
  const read = readBackupFile(filePath);
  if (!read.ok || !read.file || !read.data) return { ok: false, error: read.error ?? "Respaldo inválido" };
  const counts: Record<string, number> = {};
  for (const [model, rows] of Object.entries(read.data)) counts[model] = Array.isArray(rows) ? rows.length : 0;
  return {
    ok: true,
    encrypted: read.encrypted,
    backupVersion: read.file.backupVersion ?? "1.0",
    createdAt: read.file.createdAt,
    checksum: read.file.checksum,
    checksumValid: read.checksumValid,
    counts,
    tables: Object.keys(counts),
  };
}

export interface RestoreResult {
  ok: boolean;
  restored?: Record<string, number>;
  preRestoreFile?: string;
  error?: string;
}

// Borra TODOS los datos de negocio y restaura desde un archivo de respaldo.
// - Exige checksum válido (si el archivo lo trae).
// - Crea un respaldo de seguridad previo (a menos que opts.preRestoreBackup === false).
// - Todo el borrado+inserción ocurre en una transacción.
// Nunca se llama desde pruebas sobre la BD activa: siempre sobre copias.
export async function restoreFromBackup(
  filePath: string,
  opts: { preRestoreBackup?: boolean } = {}
): Promise<RestoreResult> {
  try {
    const read = readBackupFile(filePath);
    if (!read.ok || !read.data) return { ok: false, error: read.error ?? "Respaldo inválido" };
    if (!read.checksumValid) {
      return { ok: false, error: "El checksum del respaldo no coincide: archivo alterado o corrupto" };
    }
    const data = read.data;

    // 1) Respaldo de seguridad previo (obligatorio salvo uso interno).
    let preRestoreFile: string | undefined;
    if (opts.preRestoreBackup !== false) {
      const folder = path.dirname(filePath);
      const cfg = await getBackupConfig();
      const pre = await runBackup({ ...cfg, folder, retentionDays: 0 }, { persistState: false });
      if (!pre.ok || !pre.file) {
        return { ok: false, error: `No se pudo crear el respaldo de seguridad previo: ${pre.error ?? "desconocido"}` };
      }
      preRestoreFile = pre.file;
    }

    // Config que se CONSERVA (no se restaura): correo y respaldos.
    const PRESERVE_SETTINGS = /^email_report\.|^backupConfig$/;

    const reviveDates = (rows: unknown[]): unknown[] =>
      (rows as Record<string, unknown>[]).map((row) => {
        const out: Record<string, unknown> = { ...row };
        for (const [k, v] of Object.entries(out)) {
          if (typeof v === "string" && /^20\d{2}-\d{2}-\d{2}T[\d:.]+Z?$/.test(v)) {
            const d = new Date(v);
            if (!isNaN(d.getTime())) out[k] = d;
          }
        }
        return out;
      });

    const order = getModelOrder();
    const result: Record<string, number> = {};

    await prisma.$transaction(
      async (tx) => {
        const client = tx as unknown as Record<
          string,
          { deleteMany: (a?: unknown) => Promise<unknown>; createMany: (a: unknown) => Promise<{ count: number }> }
        >;

        // Borrar en orden inverso de dependencias.
        for (const model of [...order].reverse()) {
          if (SKIP_MODELS.has(model)) continue;
          const delegate = client[model];
          if (!delegate || typeof delegate.deleteMany !== "function") continue;
          if (model === "appSetting") {
            await delegate.deleteMany({
              where: { key: { not: { in: ["backupConfig"] } }, NOT: [{ key: { startsWith: "email_report." } }] },
            });
          } else {
            await delegate.deleteMany({});
          }
        }

        // Insertar en orden de dependencias.
        for (const model of order) {
          if (SKIP_MODELS.has(model)) continue;
          let rows = data[model];
          if (!Array.isArray(rows) || rows.length === 0) continue;
          if (model === "appSetting") {
            rows = rows.filter((s) => {
              const key = (s as { key?: string }).key || "";
              return !PRESERVE_SETTINGS.test(key);
            });
          }
          result[model] = await insertRowsInTx(tx, model, reviveDates(rows));
        }
      },
      { timeout: 120000 }
    );

    const counts = Object.fromEntries(Object.entries(result).filter(([, n]) => n > 0));
    return { ok: true, restored: counts, preRestoreFile };
  } catch (e) {
    const error = e instanceof Error ? e.message : "Error desconocido al restaurar";
    console.error("[backup] restore error:", error);
    return { ok: false, error };
  }
}

// createMany sobre un cliente de transacción.
async function insertRowsInTx(tx: unknown, model: string, rows: unknown[]): Promise<number> {
  if (rows.length === 0) return 0;
  const delegate = (tx as unknown as Record<string, { createMany: (a: unknown) => Promise<{ count: number }> }>)[model];
  if (!delegate || typeof delegate.createMany !== "function") return 0;
  let inserted = 0;
  const BATCH = 200;
  for (let i = 0; i < rows.length; i += BATCH) {
    const chunk = rows.slice(i, i + BATCH);
    const res = await delegate.createMany({ data: chunk });
    inserted += res.count;
  }
  return inserted;
}
