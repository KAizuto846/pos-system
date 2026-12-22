// Sistema de respaldos automáticos.
// Exporta TODAS las tablas de la base de datos a un archivo JSON y lo guarda
// en la ruta configurada. Configurable: frecuencia (horas), retención (días)
// y carpeta de destino. Config persistida en AppSetting (key: backupConfig).

import { prisma } from "@/lib/db";
import * as fs from "node:fs";
import * as path from "node:path";

export interface BackupCloudConfig {
 provider: "none" | "gdrive" | "onedrive" | "dropbox" | "custom";
 path: string;
}

export interface BackupConfig {
 enabled: boolean;
 intervalHours: number; // cada cuántas horas se ejecuta
 retentionDays: number; // cuántos días se conservan los archivos (0 = conservar siempre)
 folder: string; // ruta donde se guardan los archivos
 cloud?: BackupCloudConfig; // copia opcional a carpeta sincronizada de nube
 lastRunAt?: string | null; // última vez que se ejecutó
 lastResult?: string | null; // resumen del último respaldo
}

const DEFAULT_CONFIG: BackupConfig = {
  enabled: false,
  intervalHours: 24,
  retentionDays: 30,
  folder: "",
  lastRunAt: null,
  lastResult: null,
};

// Ruta por defecto: carpeta "backups" junto a la base de datos (userData en
// Electron, o la carpeta del server en web).
function defaultFolder(): string {
  const userData = process.env.POS_USER_DATA;
  if (userData) return path.join(userData, "backups");
  // fallback: directorio de trabajo del servidor standalone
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

// Exporta TODAS las tablas de la base a un objeto plano.
// Genérico vía reflect sobre el cliente Prisma: cubre automáticamente los
// modelos existentes y cualquier modelo nuevo (antes se listaban a mano y
// el respaldo se quedaba viejo — faltaban gastos fijos, auditoría, etc.).
// Orden determinista: primero tablas de referencia, luego las que dependen.

// Orden que respeta las llaves foráneas: referencias primero (user,
// department, supplier, paymentMethod, taxRule), luego productos, órdenes,
// ventas y por último logs/sesiones. Obligatorio para restaurar sin
// desactivar foreign keys (en SQLite el PRAGMA no aplica dentro de la tx).
const DUMP_ORDER = [
 "user", "department", "supplier", "paymentMethod", "taxRule", "customer",
 "product", "productLine", "productBatch", "supplierOrder",
 "supplierOrderItem", "sale", "saleItem", "fixedExpense", "cashEntry",
 "refund", "shiftReport", "taxLog", "customerWishlistItem",
 "deliveryNotice", "piecesLog", "stockAlert", "auditLog", "notification",
 "account", "session", "verificationToken", "appSetting",
];

// Tablas que NO se respaldan: solo ruido transitorio de sincronización.
const SKIP_MODELS = new Set(["syncLog"]);

async function dumpAllData(): Promise<Record<string, unknown[]>> {
 const client = prisma as unknown as Record<string, { findMany: () => Promise<unknown[]> }>;
 const data: Record<string, unknown[]> = {};

 for (const model of DUMP_ORDER) {
 if (SKIP_MODELS.has(model)) continue;
 const delegate = client[model];
 if (!delegate || typeof delegate.findMany !== "function") continue;
 data[model] = await delegate.findMany();
 }

 // Modelos nuevos no listados en DUMP_ORDER: respaldarlos también.
 const known = new Set(Object.keys(data).concat(Array.from(SKIP_MODELS)));
 for (const [key, delegate] of Object.entries(client)) {
 if (known.has(key)) continue;
 if (!delegate || typeof delegate !== "object" || typeof delegate.findMany !== "function") continue;
 if (key.startsWith("_") || key === "$" || typeof key !== "string") continue;
 try {
 const rows = await delegate.findMany();
 if (Array.isArray(rows)) data[key] = rows;
 } catch {
 // delegados internos que no son modelos: ignorar
 }
 }

 return data;
}

// Borra los archivos de respaldo más antiguos que retentionDays.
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

// Ejecuta un respaldo completo. Devuelve un resumen.
export async function runBackup(cfg?: BackupConfig): Promise<{ ok: boolean; file?: string; error?: string }> {
 const config = cfg || (await getBackupConfig());

 // Intenta escribir en la carpeta configurada; si no se puede (unidad
 // desconectada, permisos, ruta inválida — típico en Windows con Program
 // Files o una USB desconectada), cae a la carpeta por defecto en vez de
 // perder el respaldo.
 const tryFolders = [config.folder || defaultFolder(), defaultFolder()]
 .filter((f, i, arr) => f && arr.indexOf(f) === i);

 for (const folder of tryFolders) {
 try {
 fs.mkdirSync(folder, { recursive: true });
 // Prueba de escritura real: mkdir puede pasar con una carpeta que no
 // acepta archivos (permisos NTFS raros).
 const probe = path.join(folder, `.probe-${process.pid}`);
 fs.writeFileSync(probe, "ok");
 fs.unlinkSync(probe);

 const data = await dumpAllData();
 const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
 const filename = `backup-${stamp}.json`;
 const fullPath = path.join(folder, filename);

 const payload = {
 app: "pos-system",
 backupVersion: "1.0",
 createdAt: new Date().toISOString(),
 data,
 };

 fs.writeFileSync(fullPath, JSON.stringify(payload, null, 2), "utf8");
 const removed = cleanOldBackups(folder, config.retentionDays);

 // Copia a la nube (carpeta sincronizada del proveedor): best-effort; si falla,
 // el respaldo local sigue siendo válido y se anota el motivo.
 let cloudNote = "";
 const cloud = config.cloud && config.cloud.provider !== "none" ? config.cloud : null;
 if (cloud && cloud.path.trim()) {
  try {
   fs.mkdirSync(cloud.path, { recursive: true });
   const cloudTarget = path.join(cloud.path, filename);
   fs.copyFileSync(fullPath, cloudTarget);
   cloudNote = ` · Nube (${cloud.provider}): copiado a ${cloudTarget}`;
  } catch (e) {
   cloudNote = ` · Nube (${cloud.provider}): error ${e instanceof Error ? e.message : "desconocido"}`;
  }
 }

 const sizeKb = Math.round(fs.statSync(fullPath).size / 1024);
 const counts = Object.entries(data).map(([k, v]) => `${k}:${v.length}`).join(", ");
 const fallbackNote = folder !== tryFolders[0]
 ? " (carpeta configurada sin acceso — se usó la carpeta por defecto)"
 : "";
 const cleanNote = config.retentionDays <= 0
 ? "Limpieza: conservar siempre (sin borrar)"
 : `Limpieza: ${removed} archivo(s) eliminado(s)`;
 const result = `Respaldo OK (${sizeKb} KB) · ${counts} · ${cleanNote}${fallbackNote}${cloudNote}`;

 await saveBackupConfig({ ...config, lastRunAt: new Date().toISOString(), lastResult: result });
 return { ok: true, file: fullPath };
 } catch (e) {
 const isLast = folder === tryFolders[tryFolders.length - 1];
 if (!isLast) continue; // intenta con la siguiente carpeta
 const error = e instanceof Error ? `${e.message} (ruta: ${folder})` : `Error desconocido (ruta: ${folder})`;
 await saveBackupConfig({ ...config, lastRunAt: new Date().toISOString(), lastResult: `Error: ${error}` });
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

// ─── Restauración ──────────────────────────────────────────────
// Borra TODOS los datos actuales y restaura desde un archivo de respaldo.
// Con foreign_keys desactivadas el orden de inserción no importa. Todo en
// una transacción: si algo falla, la base queda como estaba.

interface BackupPayload {
 app?: string;
 backupVersion?: string;
 createdAt?: string;
 data?: Record<string, unknown[]>;
}

export async function restoreFromBackup(
 filePath: string
): Promise<{ ok: boolean; restored?: Record<string, number>; error?: string }> {
 try {
 if (!fs.existsSync(filePath)) return { ok: false, error: "Archivo no encontrado" };

 const raw = fs.readFileSync(filePath, "utf8");
 let payload: BackupPayload;
 try {
 payload = JSON.parse(raw);
 } catch {
 return { ok: false, error: "El archivo no es un respaldo válido (JSON corrupto)" };
 }
 if (payload?.app !== "pos-system" || !payload.data) {
 return { ok: false, error: "El archivo no es un respaldo de este sistema" };
 }

 const data = payload.data;

 // Config que se CONSERVA (no se restaura): la de correo y la de respaldos
 // — restaurarlas apuntaría a un SMTP/carpeta del pasado.
 const PRESERVE_SETTINGS = /^email_report\.|^backupConfig$/;

 // Fechas: Prisma acepta ISO strings en createMany, pero por seguridad se
 // convierten los campos *_at / *At conocidos a Date.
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

 const result: Record<string, number> = {};

 await prisma.$transaction(
 async (tx) => {
 // El orden de borrado (reverso) e inserción (directo) respeta las
 // llaves foráneas — el PRAGMA foreign_keys es no-op dentro de una tx.
 // Borrar TODO en orden inverso de dependencias.
 // appSetting: solo las claves que SÍ se restauran (se conservan las de
 // correo/respaldos para no romper la config actual).
 for (const model of [...DUMP_ORDER].reverse()) {
 if (SKIP_MODELS.has(model)) continue;
 const delegate = (tx as unknown as Record<string, { deleteMany: (a?: unknown) => Promise<unknown> }>)[model];
 if (!delegate || typeof delegate.deleteMany !== "function") continue;
 if (model === "appSetting") {
 await delegate.deleteMany({ where: { key: { not: { in: ["backupConfig"] } }, NOT: [{ key: { startsWith: "email_report." } }] } });
 } else {
 await delegate.deleteMany({});
 }
 }

 // Insertar en orden de dependencias
 for (const model of DUMP_ORDER) {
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

 // backupConfig y email_report.* sobrevivieron: se preservaron en el delete.
 const counts = Object.fromEntries(Object.entries(result).filter(([, n]) => n > 0));
 return { ok: true, restored: counts };
 } catch (e) {
 const error = e instanceof Error ? e.message : "Error desconocido al restaurar";
 console.error("[backup] restore error:", error);
 return { ok: false, error };
 }
}

// createMany sobre un cliente de transacción.
async function insertRowsInTx(
 tx: unknown,
 model: string,
 rows: unknown[]
): Promise<number> {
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
