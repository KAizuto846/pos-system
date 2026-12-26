'use client';

// Miniatura y editor de imagen de producto (DISENO-MEJORAS-13 §2).
// La compresión a 300×300 WebP se hace en el navegador con canvas (sin sharp).

import { PRINT } from "@/lib/palette";
import { useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

function imageUrl(productId: number, version: string | number | null | undefined): string {
  return `/api/products/${productId}/image${version ? `?v=${encodeURIComponent(String(version))}` : ''}`;
}

export function ProductThumb({
 productId,
 version,
 size = 32,
 alt = "",
}: {
 productId: number;
 version?: string | number | null;
 size?: number;
 /** Texto alternativo: en tablas se pasa el nombre; decorativa en resultados densos. */
 alt?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed || !version) {
    return (
      <div
        className="flex shrink-0 items-center justify-center rounded-md border border-line bg-surface-2 text-caption text-fg-subtle"
        style={{ width: size, height: size }}
        title="Sin imagen"
      >
        <img src="/icons/helios-mark.svg" alt="" aria-hidden className="h-4 w-4 opacity-50 [image-rendering:pixelated]" />
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={imageUrl(productId, version)}
      alt={alt}
      width={size}
      height={size}
      className="shrink-0 rounded-md border border-line object-cover"
      style={{ width: size, height: size }}
      onError={() => setFailed(true)}
    />
  );
}

async function fileToWebpDataUrl(file: File, size = 300): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo leer la imagen'));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('sin canvas');
    const scale = Math.max(size / img.width, size / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    // Fondo blanco para PNG con transparencia (WebP lo soporta, pero una foto
    // de producto sobre transparente se ve rara en la tabla).
    ctx.fillStyle = PRINT.paper;
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
    return canvas.toDataURL('image/webp', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function ProductImageEditor({
  productId,
  name,
  version,
  onChanged,
}: {
  productId: number;
  name: string;
  version?: string | null;
  onChanged: (imageUpdatedAt: string | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [localVersion, setLocalVersion] = useState<string | null>(version ?? null);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) {
      toast.error('Usa una imagen PNG, JPG o WebP');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('La imagen es demasiado grande (máx 5 MB)');
      return;
    }
    setBusy(true);
    try {
      const dataUrl = await fileToWebpDataUrl(file);
      const res = await fetch(`/api/products/${productId}/image`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: dataUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar la imagen');
      setLocalVersion(data.imageUpdatedAt || new Date().toISOString());
      onChanged(data.imageUpdatedAt || new Date().toISOString());
      toast.success('Imagen guardada');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al subir la imagen');
    } finally {
      setBusy(false);
    }
  };

  const removeImage = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/products/${productId}/image`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo quitar la imagen');
      setLocalVersion(null);
      onChanged(null);
      toast.success('Imagen eliminada');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al quitar la imagen');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center gap-3 rounded-md border border-line p-3">
      <ProductThumb productId={productId} version={localVersion} size={64} />
      <div className="min-w-0 flex-1">
        <p className="text-body font-medium text-fg">Imagen del producto</p>
        <p className="truncate text-small text-fg-muted">{name} · se recorta a 300×300 WebP</p>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <Button type="button" variant="secondary" size="sm" onClick={() => inputRef.current?.click()} disabled={busy}>
        {busy ? 'Guardando…' : 'Subir'}
      </Button>
      {localVersion && (
        <Button type="button" variant="ghost" size="icon" onClick={() => void removeImage()} disabled={busy} title="Quitar imagen" aria-label="Quitar imagen">
          <Trash2 className="h-4 w-4 text-danger-700" />
        </Button>
      )}
    </div>
  );
}
