// Imágenes de producto (DISENO-MEJORAS-13 §2).
//
// El archivo se guarda en %POS_USER_DATA%/uploads/products/<id>.webp — nunca en
// public/ (en el .exe está dentro de app.asar y es de solo lectura). El
// navegador comprime a 300×300 WebP con canvas (como el avatar) y el servidor
// solo valida firma y tamaño: nada de sharp en el camino crítico.
import fs from 'node:fs';
import path from 'node:path';

const MAX_BYTES = 3 * 1024 * 1024; // ~3 MB; una imagen 300×300 webp pesa KB

export function productUploadsDir(): string {
  return path.join(process.env.POS_USER_DATA || process.cwd(), 'uploads', 'products');
}

export function productImageFile(productId: number): string {
  return path.join(productUploadsDir(), `${productId}.webp`);
}

export function productImageExists(productId: number): boolean {
  try {
    return fs.existsSync(productImageFile(productId));
  } catch {
    return false;
  }
}

export type DecodedImage = { ok: true; buffer: Buffer; contentType: string } | { ok: false; error: string };

/** Acepta dataURL de canvas (webp/png/jpeg), valida firma mágica y tamaño. */
export function decodeImageDataUrl(dataUrl: unknown): DecodedImage {
  if (typeof dataUrl !== 'string') return { ok: false, error: 'Imagen inválida' };
  const m = /^data:image\/(webp|png|jpeg|jpg);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!m) return { ok: false, error: 'Formato no soportado (usa WebP, PNG o JPEG)' };
  const buffer = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
  if (buffer.length === 0) return { ok: false, error: 'Imagen vacía' };
  if (buffer.length > MAX_BYTES) return { ok: false, error: 'La imagen supera 3 MB' };

  // Firma mágica: no confiar solo en el dataURL que manda el cliente.
  const isWebp = buffer.length > 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  const isPng = buffer.length > 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isJpeg = buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (!isWebp && !isPng && !isJpeg) return { ok: false, error: 'El archivo no es una imagen válida' };

  const contentType = isWebp ? 'image/webp' : isPng ? 'image/png' : 'image/jpeg';
  return { ok: true, buffer, contentType };
}

/** Guarda la imagen y devuelve su ruta relativa para Product.imagePath. */
export function saveProductImage(productId: number, buffer: Buffer): string {
  const dir = productUploadsDir();
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(productImageFile(productId), buffer);
  return path.posix.join('uploads', 'products', `${productId}.webp`);
}

export function removeProductImage(productId: number): void {
  try {
    const file = productImageFile(productId);
    if (fs.existsSync(file)) fs.unlinkSync(file);
  } catch {
    // borrar es best-effort
  }
}
