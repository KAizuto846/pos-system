'use client';

// Ticket de compra / nota de la recepción de un pedido (FEAT-01).
// El cajero puede adjuntar una imagen (del dispositivo o de la cuenta en la
// nube ya configurada en Respaldos) o escribir la nota de texto.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, Upload, Cloud, X, Search, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { compressImageFileToDataUrl } from '@/lib/client-image';

interface CloudFile {
  rel: string;
  name: string;
  size: number;
  mtime: string;
}

interface OrderReceiptPanelProps {
  /** Nota de texto (controlada por el diálogo padre). */
  note: string;
  onNoteChange: (value: string) => void;
  /** Imagen elegida del dispositivo (dataURL) todavía sin guardar. */
  localImage: string | null;
  onLocalImage: (dataUrl: string | null) => void;
  /** Archivo de la nube elegido (ruta relativa). */
  cloudFile: string | null;
  onCloudFile: (rel: string | null) => void;
  /** Imagen ya guardada en el servidor (URL con versión). */
  existingImageUrl: string | null;
  /** True si el usuario pidió quitar una imagen ya guardada. */
  removeExisting: boolean;
  onRemoveExisting: (value: boolean) => void;
  disabled?: boolean;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function OrderReceiptPanel({
  note,
  onNoteChange,
  localImage,
  onLocalImage,
  cloudFile,
  onCloudFile,
  existingImageUrl,
  removeExisting,
  onRemoveExisting,
  disabled,
}: OrderReceiptPanelProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [cloudOpen, setCloudOpen] = useState(false);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [cloudQuery, setCloudQuery] = useState('');
  const [cloudFiles, setCloudFiles] = useState<CloudFile[]>([]);
  const [cloudInfo, setCloudInfo] = useState<{ configured: boolean; provider: string; folder: string; truncated: boolean } | null>(null);
  const [cloudError, setCloudError] = useState('');

  const preview = localImage || (cloudFile ? `/api/cloud/files?preview=${encodeURIComponent(cloudFile)}` : null)
    || (existingImageUrl && !removeExisting ? existingImageUrl : null);

  const handlePick = async (file: File | null | undefined) => {
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      onLocalImage(dataUrl);
      onCloudFile(null);
      onRemoveExisting(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo leer la imagen');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const loadCloud = useCallback(async (q: string) => {
    setCloudLoading(true);
    setCloudError('');
    try {
      const res = await fetch(`/api/cloud/files${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo leer la nube');
      setCloudFiles(Array.isArray(data.files) ? data.files : []);
      setCloudInfo({
        configured: Boolean(data.configured),
        provider: String(data.provider || 'none'),
        folder: String(data.folder || ''),
        truncated: Boolean(data.truncated),
      });
    } catch (e) {
      setCloudError(e instanceof Error ? e.message : 'No se pudo leer la nube');
      setCloudFiles([]);
    } finally {
      setCloudLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!cloudOpen) return;
    const timer = setTimeout(() => void loadCloud(cloudQuery), 250);
    return () => clearTimeout(timer);
  }, [cloudOpen, cloudQuery, loadCloud]);

  const clearImage = () => {
    if (localImage) onLocalImage(null);
    if (cloudFile) onCloudFile(null);
    if (existingImageUrl && !localImage && !cloudFile) onRemoveExisting(true);
    if (fileRef.current) fileRef.current.value = '';
  };

  return (
    <div className="rounded-md border border-line bg-surface-2/40 p-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-sm font-medium text-fg-muted flex items-center gap-1.5">
            <ImageIcon className="h-4 w-4" aria-hidden /> Ticket de compra / nota
          </span>
          <p className="text-caption text-fg-subtle mt-0.5">
            Adjunta la foto del ticket (del dispositivo o de tu cuenta en la nube) o escribe la nota si te la enviaron como texto.
          </p>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="receipt-note" className="text-caption text-fg-subtle">Nota (opcional)</Label>
        <textarea
          id="receipt-note"
          value={note}
          onChange={(e) => onNoteChange(e.target.value)}
          placeholder="Ej. Nota del proveedor: 3 cajas de paracetamol, 1 caja dañada..."
          rows={2}
          maxLength={2000}
          disabled={disabled}
          className="flex min-h-[56px] w-full rounded-md border border-line bg-surface px-3 py-2 text-small text-fg placeholder:text-fg-subtle focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand/60 disabled:opacity-60"
        />
        <p className="text-caption text-fg-subtle text-right">{note.length}/2000</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => void handlePick(e.target.files?.[0])}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 text-xs"
          disabled={disabled || busy}
          onClick={() => fileRef.current?.click()}
        >
          {busy ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Upload className="mr-1 h-3 w-3" />}
          Del dispositivo
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 text-xs"
          disabled={disabled}
          aria-expanded={cloudOpen}
          onClick={() => setCloudOpen((v) => !v)}
        >
          <Cloud className="mr-1 h-3 w-3" />
          De la nube
        </Button>
        {preview && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 text-xs text-danger-700"
            disabled={disabled}
            onClick={clearImage}
          >
            <X className="mr-1 h-3 w-3" /> Quitar imagen
          </Button>
        )}
        {preview && (
          <span className="text-caption text-fg-subtle">
            {localImage ? 'Imagen nueva (se guardará al confirmar)' : cloudFile ? `De la nube: ${cloudFile.split('/').pop()}` : 'Ticket guardado'}
          </span>
        )}
      </div>

      {error && (
        <p role="alert" className="rounded-md border border-danger-600/50 bg-danger-600/10 px-3 py-2 text-caption text-danger-700">
          {error}
        </p>
      )}

      {preview && (
        <div className="flex items-start gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={preview}
            alt="Ticket de compra adjunto"
            className="max-h-40 max-w-[220px] rounded-md border border-line object-contain bg-surface"
          />
        </div>
      )}

      {cloudOpen && (
        <div className="rounded-md border border-line bg-surface p-3 space-y-2" data-no-drag>
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
              <Input
                value={cloudQuery}
                onChange={(e) => setCloudQuery(e.target.value)}
                placeholder="Buscar imagen en la nube..."
                className="h-8 pl-8 text-xs"
              />
            </div>
            <Button type="button" size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setCloudOpen(false)}>
              Cerrar
            </Button>
          </div>
          {cloudError && <p className="text-caption text-danger-700">{cloudError}</p>}
          {cloudLoading ? (
            <p className="flex items-center gap-2 text-xs text-fg-subtle"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Leyendo carpeta…</p>
          ) : !cloudInfo?.configured ? (
            <p className="text-caption text-fg-subtle">
              No hay una cuenta en la nube configurada en este equipo. Configúrala en <span className="font-medium text-fg-muted">Importar → Respaldos</span> (proveedor y carpeta sincronizada) y vuelve a intentar.
            </p>
          ) : cloudFiles.length === 0 ? (
            <p className="text-caption text-fg-subtle">
              No se encontraron imágenes (jpg/png/webp) en {cloudInfo.folder}.
            </p>
          ) : (
            <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
              {cloudFiles.map((f) => (
                <button
                  key={f.rel}
                  type="button"
                  onClick={() => { onCloudFile(f.rel); onLocalImage(null); onRemoveExisting(false); setCloudOpen(false); }}
                  className={`flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left transition-colors ${
                    cloudFile === f.rel ? 'border-brand-strong bg-brand/10' : 'border-line hover:bg-surface-2'
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/cloud/files?preview=${encodeURIComponent(f.rel)}`}
                    alt=""
                    loading="lazy"
                    className="h-9 w-9 shrink-0 rounded border border-line object-cover bg-surface"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs text-fg">{f.name}</span>
                    <span className="block truncate text-caption text-fg-subtle">{f.rel} · {formatSize(f.size)}</span>
                  </span>
                </button>
              ))}
              {cloudInfo.truncated && (
                <p className="text-caption text-fg-subtle">Se muestran las primeras 300 imágenes; usa la búsqueda para acotar.</p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
