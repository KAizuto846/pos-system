// Ticket de compra / nota de la recepción de pedidos (FEAT-01).
//
// - Imagen: se guarda en %POS_USER_DATA%/uploads/order-receipts/<pedido>.webp
//   (nunca en public/: dentro del .exe es de solo lectura). El navegador
//   comprime a WebP con canvas antes de subir; el servidor valida firma mágica
//   y tamaño.
// - Texto: la nota que el proveedor manda como texto se guarda en
//   supplier_orders.receipt_note.
// - Nube: la "cuenta vinculada" es la carpeta sincronizada configurada en
//   Respaldos (BackupConfig.cloud.path, p. ej. Google Drive Desktop). Se listan
//   solo imágenes de esa carpeta y se copian al recibir.
import fs from "node:fs";
import path from "node:path";
import { getBackupConfig } from "./backup";

const MAX_BYTES = 8 * 1024 * 1024; // 8 MB: una foto de ticket sin recomprimir
const CLOUD_IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const CLOUD_MAX_FILES = 300;
const CLOUD_MAX_DEPTH = 2;

export function orderReceiptsDir(): string {
  return path.join(process.env.POS_USER_DATA || process.cwd(), "uploads", "order-receipts");
}

export function orderReceiptFile(orderId: number): string {
  return path.join(orderReceiptsDir(), `${orderId}.webp`);
}

export type ReceiptImage =
  | { ok: true; buffer: Buffer; contentType: string; ext: "webp" | "png" | "jpg" }
  | { ok: false; error: string };

/** Valida una imagen (dataURL de canvas) por firma mágica y tamaño. */
export function decodeReceiptDataUrl(dataUrl: unknown): ReceiptImage {
  if (typeof dataUrl !== "string") return { ok: false, error: "Imagen inválida" };
  const m = /^data:image\/(webp|png|jpeg|jpg);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!m) return { ok: false, error: "Formato no soportado (usa WebP, PNG o JPEG)" };
  const buffer = Buffer.from(m[2].replace(/\s+/g, ""), "base64");
  return validateReceiptBuffer(buffer);
}

/** Valida bytes crudos (p. ej. leídos de la nube) por firma mágica y tamaño. */
export function validateReceiptBuffer(buffer: Buffer): ReceiptImage {
  if (buffer.length === 0) return { ok: false, error: "Imagen vacía" };
  if (buffer.length > MAX_BYTES) return { ok: false, error: "La imagen supera 8 MB" };
  const isWebp =
    buffer.length > 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP";
  const isPng =
    buffer.length > 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isJpeg = buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (!isWebp && !isPng && !isJpeg) return { ok: false, error: "El archivo no es una imagen válida" };
  if (isWebp) return { ok: true, buffer, contentType: "image/webp", ext: "webp" };
  if (isPng) return { ok: true, buffer, contentType: "image/png", ext: "png" };
  return { ok: true, buffer, contentType: "image/jpeg", ext: "jpg" };
}

/** Guarda la imagen del ticket y devuelve su ruta relativa. */
export function saveOrderReceiptImage(orderId: number, buffer: Buffer): string {
  const dir = orderReceiptsDir();
  fs.mkdirSync(dir, { recursive: true });
  // Limpia variantes anteriores (mismo pedido con otra extensión).
  for (const ext of ["webp", "png", "jpg"]) {
    try {
      fs.unlinkSync(path.join(dir, `${orderId}.${ext}`));
    } catch {
      /* no existía */
    }
  }
  const file = path.join(dir, `${orderId}.webp`);
  fs.writeFileSync(file, buffer);
  return path.posix.join("uploads", "order-receipts", `${orderId}.webp`);
}

export function removeOrderReceiptImage(orderId: number): void {
  for (const ext of ["webp", "png", "jpg"]) {
    try {
      fs.unlinkSync(path.join(orderReceiptsDir(), `${orderId}.${ext}`));
    } catch {
      /* no existía */
    }
  }
}

export function readOrderReceiptImage(orderId: number): { buffer: Buffer; contentType: string } | null {
  for (const ext of ["webp", "png", "jpg"]) {
    const file = path.join(orderReceiptsDir(), `${orderId}.${ext}`);
    if (!fs.existsSync(file)) continue;
    const buffer = fs.readFileSync(file);
    const contentType = ext === "webp" ? "image/webp" : ext === "png" ? "image/png" : "image/jpeg";
    return { buffer, contentType };
  }
  return null;
}

// ─── Nube (carpeta sincronizada de Respaldos) ──────────────────────────────

export interface CloudImageFile {
  /** Ruta relativa a la carpeta de la nube (separa subcarpetas con /). */
  rel: string;
  name: string;
  size: number;
  mtime: string;
}

export interface CloudImagesResult {
  configured: boolean;
  provider: string;
  folder: string;
  files: CloudImageFile[];
  truncated: boolean;
}

/**
 * Resuelve una ruta relativa dentro de la carpeta de la nube y rechaza
 * cualquier intento de salir de ella (../, rutas absolutas, enlaces).
 */
export function resolveCloudRelative(root: string, rel: string): string | null {
  if (!rel || typeof rel !== "string") return null;
  const cleaned = rel.replace(/\\/g, "/");
  if (cleaned.startsWith("/") || cleaned.split("/").includes("..")) return null;
  const rootResolved = path.resolve(root);
  const full = path.resolve(rootResolved, cleaned);
  const prefix = rootResolved.endsWith(path.sep) ? rootResolved : rootResolved + path.sep;
  if (!full.startsWith(prefix)) return null;
  return full;
}

function isCloudImageName(name: string): boolean {
  return CLOUD_IMAGE_EXTS.has(path.extname(name).toLowerCase());
}

/** Lista las imágenes (jpg/png/webp) de la carpeta de nube configurada. */
export async function listCloudImages(): Promise<CloudImagesResult> {
  const cfg = await getBackupConfig();
  const cloud = cfg.cloud;
  const empty: CloudImagesResult = {
    configured: false,
    provider: cloud?.provider || "none",
    folder: cloud?.path || "",
    files: [],
    truncated: false,
  };
  if (!cloud || cloud.provider === "none" || !cloud.path || !cloud.path.trim()) return empty;

  const root = cloud.path.trim();
  let rootStat: fs.Stats;
  try {
    rootStat = fs.statSync(root);
  } catch {
    return empty; // carpeta no existe en este equipo
  }
  if (!rootStat.isDirectory()) return empty;

  const files: CloudImageFile[] = [];
  let truncated = false;

  const walk = (dir: string, depth: number) => {
    if (truncated || depth > CLOUD_MAX_DEPTH) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (files.length >= CLOUD_MAX_FILES) {
        truncated = true;
        return;
      }
      if (entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      } else if (entry.isFile() && isCloudImageName(entry.name)) {
        try {
          const st = fs.statSync(full);
          files.push({
            rel: path.relative(root, full).split(path.sep).join("/"),
            name: entry.name,
            size: st.size,
            mtime: st.mtime.toISOString(),
          });
        } catch {
          /* archivo ilegible: se omite */
        }
      }
    }
  };
  walk(root, 0);

  files.sort((a, b) => (a.mtime < b.mtime ? 1 : a.mtime > b.mtime ? -1 : a.name.localeCompare(b.name)));
  return { configured: true, provider: cloud.provider, folder: root, files, truncated };
}

/** Lee una imagen de la carpeta de nube (ruta relativa validada). */
export async function readCloudImage(rel: string): Promise<ReceiptImage> {
  const cfg = await getBackupConfig();
  const cloud = cfg.cloud;
  if (!cloud || cloud.provider === "none" || !cloud.path || !cloud.path.trim()) {
    return { ok: false, error: "No hay una cuenta en la nube configurada" };
  }
  const full = resolveCloudRelative(cloud.path.trim(), rel);
  if (!full) return { ok: false, error: "Ruta inválida" };
  if (!isCloudImageName(full)) return { ok: false, error: "El archivo no es una imagen" };
  let real: string;
  try {
    real = fs.realpathSync(full);
  } catch {
    return { ok: false, error: "Archivo no encontrado" };
  }
  const realRoot = fs.realpathSync(cloud.path.trim());
  const prefix = realRoot.endsWith(path.sep) ? realRoot : realRoot + path.sep;
  if (!real.startsWith(prefix)) return { ok: false, error: "Ruta inválida" };
  const st = fs.statSync(real);
  if (st.size > MAX_BYTES) return { ok: false, error: "La imagen supera 8 MB" };
  try {
    return validateReceiptBuffer(fs.readFileSync(real));
  } catch {
    return { ok: false, error: "No se pudo leer la imagen" };
  }
}
