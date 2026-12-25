'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { Upload, FileSpreadsheet, Database, Check, AlertCircle, Loader2, ArrowLeft, Table2, Settings2, Play, Download, Trash2, Archive, ArchiveRestore, Clock, FolderOpen, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

interface PreviewData {
  columns: string[];
  totalRows: number;
  previewRows: Record<string, unknown>[];
  fileName: string;
  fileType: 'dbf' | 'csv' | 'xlsx' | 'json';
}

interface FieldMapping {
  sourceField: string;
  targetField: string;
}

const ENTITY_TYPES = [
  { value: 'products', label: 'Productos', icon: 'Package' },
  { value: 'suppliers', label: 'Proveedores', icon: 'Truck' },
  { value: 'departments', label: 'Departamentos', icon: 'Building2' },
] as const;

const FIELD_OPTIONS: Record<string, Array<{ value: string; label: string; required?: boolean }>> = {
  products: [
    { value: 'name', label: 'Nombre del producto', required: true },
    { value: 'barcode', label: 'Código de barras' },
    { value: 'price', label: 'Precio de venta' },
    { value: 'cost', label: 'Costo' },
    { value: 'stock', label: 'Stock actual' },
    { value: 'minStock', label: 'Stock mínimo' },
    { value: 'active', label: 'Activo (si/no)' },
    { value: 'department', label: 'Departamento' },
    { value: 'supplier', label: 'Proveedor' },
    { value: 'supplierPrice', label: 'Precio proveedor' },
  ],
  suppliers: [
    { value: 'name', label: 'Nombre del proveedor', required: true },
    { value: 'contact', label: 'Contacto' },
    { value: 'phone', label: 'Teléfono' },
    { value: 'email', label: 'Email' },
    { value: 'address', label: 'Dirección' },
  ],
  departments: [
    { value: 'name', label: 'Nombre del departamento', required: true },
    { value: 'description', label: 'Descripción' },
  ],
};

const ASPEL_AUTO_MAP: Record<string, Record<string, string>> = {
  // INVE01.DBF typical columns
  nombre: { name: 'name', note: 'Nombre del producto' },
  cve_articulo: { name: 'name', note: 'Se usará como nombre' },
  descripcion: { name: 'name', note: '' },
  descripcion_articulo: { name: 'name', note: '' },
  articulo: { name: 'name', note: '' },
  linea: { name: 'supplier', note: 'Código de línea/proveedor' },
  departamento: { name: 'department', note: 'Código de departamento' },
  stock_minimo: { name: 'minStock', note: '' },
  existencia: { name: 'stock', note: '' },
  codigo_barras: { name: 'barcode', note: '' },
  precio_venta: { name: 'price', note: '' },
  activo: { name: 'active', note: 'si/no' },
  precio: { name: 'price', note: '' },
  costo_promedio: { name: 'cost', note: '' },
  costo_ultimo: { name: 'cost', note: '' },
  costo: { name: 'cost', note: '' },
  stock: { name: 'stock', note: '' },
  minimo: { name: 'minStock', note: '' },
  min: { name: 'minStock', note: '' },
  // INVE_PROV.DBF typical columns
  precio_proveedor: { name: 'supplierPrice', note: '' },
  cve_proveedor: { name: 'supplier', note: 'Código, no nombre' },
  // PROV01.DBF typical columns
  proveedor: { name: 'name', note: '' },
  contacto: { name: 'contact', note: '' },
  telefono: { name: 'phone', note: '' },
  tel: { name: 'phone', note: '' },
  email: { name: 'email', note: '' },
  correo: { name: 'email', note: '' },
  direccion: { name: 'address', note: '' },
  dir: { name: 'address', note: '' },
};

// Alias para la ruta original
export function ImportSection() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // State
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [entityType, setEntityType] = useState<string>('products');
  const [fieldMappings, setFieldMappings] = useState<FieldMapping[]>([]);
  const [options, setOptions] = useState({
    updateExisting: true,
    createMissingSuppliers: true,
    createMissingDepartments: true,
    matchBy: 'barcode',
  });
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState(0);
  const [importResult, setImportResult] = useState<{
    imported: number;
    updated: number;
    skipped: number;
    errors: number;
    errorDetails: string[];
  } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);

  // ── Respaldo de datos ──
  const [backupConfig, setBackupConfig] = useState<{
 enabled: boolean;
 intervalHours: number;
 retentionDays: number;
 folder: string;
 cloud?: { provider: string; path: string };
 lastRunAt?: string | null;
 lastResult?: string | null;
 }>({ enabled: false, intervalHours: 24, retentionDays: 30, folder: '', cloud: { provider: 'none', path: '' } });
 // Importar un respaldo JSON desde archivo (otro equipo, USB, nube…)
 const [importBackupFile, setImportBackupFile] = useState<File | null>(null);
 const [importBackupConfirm, setImportBackupConfirm] = useState('');
 const [importBackupRunning, setImportBackupRunning] = useState(false);
 const importBackupInputRef = useRef<HTMLInputElement>(null);
  const [backupFiles, setBackupFiles] = useState<Array<{ name: string; size: number; mtime: string }>>([]);
  const [backupLoading, setBackupLoading] = useState(true);
  const [backupRunning, setBackupRunning] = useState(false);
  const [backupSaving, setBackupSaving] = useState(false);

  const loadBackupState = useCallback(async () => {
    try {
      const res = await fetch('/api/backup');
      if (!res.ok) return;
      const data = await res.json();
      if (data.config) setBackupConfig({ ...data.config, cloud: { provider: 'none', path: '', ...(data.config.cloud || {}) } });
      if (Array.isArray(data.files)) setBackupFiles(data.files);
    } catch {
      // sin conexión o sin permisos
    } finally {
      setBackupLoading(false);
    }
  }, []);

  useEffect(() => {
  queueMicrotask(() => { loadBackupState(); });
  }, [loadBackupState]);

  // ── Restauración de respaldos ──
  const [restoreFile, setRestoreFile] = useState<string | null>(null);
  const [restoreConfirmText, setRestoreConfirmText] = useState('');
  const [restoreRunning, setRestoreRunning] = useState(false);

  const openRestoreConfirm = (name: string) => {
  setRestoreFile(name);
  setRestoreConfirmText('');
  };

  const handleRestore = useCallback(async () => {
  if (!restoreFile) return;
  setRestoreRunning(true);
  try {
  const res = await fetch('/api/backup', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ action: 'restore', file: restoreFile, confirm: restoreConfirmText }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Error al restaurar');
  const counts = data.restored ? Object.entries(data.restored).map(([k, v]) => `${k}: ${v}`).join(', ') : '';
  toast.success(`Base de datos restaurada desde ${restoreFile}`);
  if (counts) console.log('Restaurado:', counts);
  setRestoreFile(null);
  setRestoreConfirmText('');
  loadBackupState();
  // Recargar la página: la sesión/config pueden haber cambiado con los datos restaurados
  setTimeout(() => window.location.reload(), 1200);
  } catch (err) {
  toast.error(err instanceof Error ? err.message : 'Error al restaurar');
  } finally {
  setRestoreRunning(false);
  }
  }, [restoreFile, restoreConfirmText, loadBackupState]);

  const handleRunBackup = useCallback(async () => {
    setBackupRunning(true);
    try {
      const res = await fetch('/api/backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'run' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error al crear respaldo');
      toast.success('Respaldo creado correctamente');
      setBackupFiles(data.files || []);
      loadBackupState();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al crear respaldo');
    } finally {
      setBackupRunning(false);
    }
  }, [loadBackupState]);

  const handleSaveBackupConfig = useCallback(async () => {
    setBackupSaving(true);
    try {
      const res = await fetch('/api/backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save',
          config: {
            enabled: backupConfig.enabled,
            intervalHours: Number(backupConfig.intervalHours) || 24,
            retentionDays: Number(backupConfig.retentionDays) || 30,
            folder: backupConfig.folder,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error al guardar');
      setBackupConfig(data.config);
      toast.success(backupConfig.enabled ? 'Respaldos automáticos activados' : 'Respaldos automáticos desactivados');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al guardar');
    } finally {
      setBackupSaving(false);
    }
  }, [backupConfig]);

  const handleImportBackupJson = useCallback(async () => {
 if (!importBackupFile) return;
 if (importBackupConfirm !== 'RESTAURAR') {
 toast.error('Escribe RESTAURAR para confirmar');
 return;
 }
 setImportBackupRunning(true);
 try {
 const fd = new FormData();
 fd.append('file', importBackupFile);
 fd.append('confirm', importBackupConfirm);
 const res = await fetch('/api/backup/import', { method: 'POST', body: fd });
 const data = await res.json().catch(() => ({}));
 if (!res.ok) throw new Error(data.error || 'Error al importar el respaldo');
 toast.success('Base de datos restaurada desde el archivo');
 setImportBackupFile(null);
 setImportBackupConfirm('');
 setTimeout(() => window.location.reload(), 1200);
 } catch (err) {
 toast.error(err instanceof Error ? err.message : 'Error al importar');
 } finally {
 setImportBackupRunning(false);
 }
 }, [importBackupFile, importBackupConfirm]);

 const formatBytes = (n: number) => {
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  };

  const handleFileSelect = useCallback(async (selectedFile: File | null) => {
    if (!selectedFile) return;

    const ext = selectedFile.name.split('.').pop()?.toLowerCase();
    if (ext !== 'dbf' && ext !== 'csv' && ext !== 'xlsx' && ext !== 'xls' && ext !== 'json') {
      toast.error('Solo se aceptan archivos .dbf, .csv, .xlsx o .json');
      return;
    }

    setFile(selectedFile);
    setPreview(null);
    setFieldMappings([]);
    setImportResult(null);
    setLoading(true);

    try {
      const formData = new FormData();
      formData.append('file', selectedFile);

      const res = await fetch('/api/import/preview', {
        method: 'POST',
        body: formData,
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Error al procesar archivo');
      }

      const data: PreviewData = await res.json();
      setPreview(data);

      // Auto-map fields based on Aspel column names
      const autoMappings: FieldMapping[] = [];
      const fieldKeys = FIELD_OPTIONS[entityType]?.map(f => f.value) || [];

      for (const col of data.columns) {
        const colLower = col.toLowerCase().replace(/\s+/g, '_');
        const aspelMatch = ASPEL_AUTO_MAP[colLower];
        let targetName = aspelMatch?.name;
        // 'proveedor' es el proveedor del producto en importaciones de productos
        if (colLower === 'proveedor' && entityType === 'products') {
          targetName = 'supplier';
        }
        if (targetName && fieldKeys.includes(targetName)) {
          autoMappings.push({ sourceField: col, targetField: targetName });
        } else if (fieldKeys.includes(colLower)) {
          // Coincidencia directa (ej. export JSON del propio sistema)
          autoMappings.push({ sourceField: col, targetField: colLower });
        }
      }

      setFieldMappings(autoMappings);
      toast.success(` Archivo cargado: ${data.totalRows.toLocaleString()} registros encontrados`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al procesar archivo');
    } finally {
      setLoading(false);
    }
  }, [entityType]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const droppedFile = e.dataTransfer.files[0];
    handleFileSelect(droppedFile);
  }, [handleFileSelect]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
  }, []);

  const handleExport = useCallback(async () => {
    setExporting(true);
    try {
      const res = await fetch('/api/products/export');
      if (!res.ok) throw new Error('Error al exportar');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `inventario-${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('Inventario exportado correctamente');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al exportar');
    } finally {
      setExporting(false);
    }
  }, []);

  const handleDeleteAll = useCallback(async () => {
    if (!deletePassword) {
      toast.error('Ingresa la contrasena');
      return;
    }
    setDeleting(true);
    try {
      const res = await fetch('/api/products/delete-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: deletePassword }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error');
      toast.success(data.message || 'Inventario eliminado');
      setShowDeleteModal(false);
      setDeletePassword('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al eliminar');
    } finally {
      setDeleting(false);
    }
  }, [deletePassword]);

  const updateMapping = useCallback((sourceField: string, targetField: string) => {
    setFieldMappings(prev => {
      const existing = prev.find(m => m.sourceField === sourceField);
      if (existing) {
        return prev.map(m => m.sourceField === sourceField ? { ...m, targetField } : m);
      }
      return [...prev, { sourceField, targetField }];
    });
  }, []);

  const removeMapping = useCallback((sourceField: string) => {
    setFieldMappings(prev => prev.filter(m => m.sourceField !== sourceField));
  }, []);
  const handleImport = useCallback(async () => {
    if (!preview || !file) return;

    const requiredFields = FIELD_OPTIONS[entityType].filter(f => f.required).map(f => f.value);
    const mappedTargets = fieldMappings.map(m => m.targetField);
    const missingRequired = requiredFields.filter(f => !mappedTargets.includes(f));

    if (missingRequired.length > 0) {
      toast.error(`Campos requeridos sin mapear: ${missingRequired.join(', ')}`);
      return;
    }

    setImporting(true);
    setImportProgress(30);
    setImportResult(null);

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('entityType', entityType);
      formData.append('fieldMappings', JSON.stringify(fieldMappings));
      formData.append('options', JSON.stringify(options));

      setImportProgress(50);

      const res = await fetch('/api/import/execute', {
        method: 'POST',
        body: formData,
      });

      setImportProgress(90);

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Error al importar');
      }

      const result = await res.json();
      setImportResult(result);
      setImportProgress(100);
      toast.success(` Importación completada: ${result.imported} nuevos, ${result.updated} actualizados`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al importar');
      setImportResult({ imported: 0, updated: 0, skipped: 0, errors: 1, errorDetails: [String(err)] });
    } finally {
      setImporting(false);
    }
  }, [preview, file, entityType, fieldMappings, options]);

  const resetAll = useCallback(() => {
    setFile(null);
    setPreview(null);
    setFieldMappings([]);
    setImportResult(null);
    setImportProgress(0);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, []);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
 <h1 className="text-h1 font-semibold tracking-tight text-fg">Datos: respaldos, importar y exportar</h1>
          <p className="mt-1 text-sm text-fg-muted">
 Tres bloques separados: <strong className="text-fg">datos del propio POS</strong> (respaldo JSON), <strong className="text-fg">exportar a CSV</strong> (inventario y finanzas) e <strong className="text-fg">importar desde otros programas</strong> (.dbf y .csv).
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={handleExport} disabled={exporting} className="border-line text-fg-muted">
            <Download className="mr-2 h-4 w-4" />
            {exporting ? 'Exportando...' : 'Exportar inventario (JSON)'}
          </Button>
          <Button variant="outline" onClick={() => setShowDeleteModal(true)} className="border-danger-800 text-danger-700 hover:bg-danger-900/30">
            <Trash2 className="mr-2 h-4 w-4" />
            Eliminar todo
          </Button>
          {importResult && (
            <Button variant="outline" onClick={resetAll} className="border-line text-fg-muted">
              <ArrowLeft className="mr-2 h-4 w-4" />
              Nueva importacion
            </Button>
          )}
        </div>
      </div>

      {/* Respaldo de datos */}
      <Card className="border-line bg-surface-2/50">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg text-fg">
            <Archive className="h-5 w-5 text-warn-700" />
            Respaldos de datos
          </CardTitle>
          <CardDescription className="text-fg-muted">
            Exporta TODA la base de datos (productos, ventas, clientes, proveedores, etc.) a un archivo JSON.
            Puedes programarlo cada cierto tiempo, elegir cuántos días conservar y dónde guardarlo.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Configuración */}
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-2">
              <Label className="flex items-center gap-1 text-xs text-fg-muted">
                <Clock className="h-3.5 w-3.5" /> Cada cuántas horas
              </Label>
              <Input
                type="number"
                min={1}
                max={8760}
                value={backupConfig.intervalHours}
                onChange={(e) => setBackupConfig(c => ({ ...c, intervalHours: parseInt(e.target.value) || 0 }))}
                className="border-line-strong bg-surface text-fg"
              />
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-1 text-xs text-fg-muted">
                <Clock className="h-3.5 w-3.5" /> Conservar (días)
              </Label>
              <Input
                type="number"
                min={1}
                max={3650}
                value={backupConfig.retentionDays}
                onChange={(e) => setBackupConfig(c => ({ ...c, retentionDays: parseInt(e.target.value) || 0 }))}
                className="border-line-strong bg-surface text-fg"
              />
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-1 text-xs text-fg-muted">
                <FolderOpen className="h-3.5 w-3.5" /> Carpeta de destino
              </Label>
              <Input
                value={backupConfig.folder}
                onChange={(e) => setBackupConfig(c => ({ ...c, folder: e.target.value }))}
                placeholder="(dejar vacío usa la carpeta por defecto del sistema)"
                className="border-line-strong bg-surface text-fg"
              />
            </div>
          </div>

          {/* Copia en la nube (carpeta sincronizada) */}
 <div className="grid gap-4 rounded-lg border border-line bg-surface/40 p-3 md:grid-cols-3">
 <div className="space-y-2">
 <Label className="text-xs text-fg-muted">Nube (copiar respaldo a…)</Label>
 <select
 className="h-10 w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-fg"
 value={backupConfig.cloud?.provider || 'none'}
 onChange={(e) => setBackupConfig(c => ({ ...c, cloud: { provider: e.target.value, path: c.cloud?.path || '' } }))}
 >
 <option value="none">Sin copia en la nube</option>
 <option value="gdrive">Google Drive (carpeta sincronizada)</option>
 <option value="onedrive">OneDrive</option>
 <option value="dropbox">Dropbox</option>
 <option value="custom">Otra carpeta / red</option>
 </select>
 </div>
 <div className="space-y-2 md:col-span-2">
 <Label className="text-xs text-fg-muted">Ruta de la carpeta sincronizada</Label>
 <Input
 value={backupConfig.cloud?.path || ''}
 onChange={(e) => setBackupConfig(c => ({ ...c, cloud: { provider: c.cloud?.provider || 'none', path: e.target.value } }))}
 placeholder="Ej. C:\Users\Riz\Google Drive\Respaldos POS"
 className="border-line-strong bg-surface text-fg"
 disabled={!backupConfig.cloud || backupConfig.cloud.provider === 'none'}
 />
 <p className="text-caption text-fg-subtle">
 Vincula tu cuenta en la app de escritorio del proveedor (Google Drive, OneDrive o Dropbox) y pega aquí
 la ruta local de la carpeta sincronizada: cada respaldo se copia ahí automáticamente.
 </p>
 </div>
 </div>

 {/* Controles */}
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={handleRunBackup} disabled={backupRunning} className="border-line text-fg-muted">
              <Download className="mr-2 h-4 w-4" />
              {backupRunning ? 'Creando...' : 'Crear respaldo ahora'}
            </Button>
            <Button variant="outline" onClick={handleSaveBackupConfig} disabled={backupSaving} className="border-line text-fg-muted">
              <Settings2 className="mr-2 h-4 w-4" />
              {backupSaving ? 'Guardando...' : 'Guardar configuración'}
            </Button>
            <Badge variant={backupConfig.enabled ? 'default' : 'outline'} className={backupConfig.enabled ? 'bg-brand/15 text-brand-strong border-brand-strong' : 'border-line-strong text-fg-subtle'}>
              {backupConfig.enabled ? 'Automático activado' : 'Automático desactivado'}
            </Badge>
          </div>

          {backupConfig.lastResult && (
            <div className="rounded-md border border-line bg-surface/50 px-3 py-2 text-xs text-fg-muted">
              <span className="text-fg-muted font-medium">Último respaldo:</span> {backupConfig.lastResult}
            </div>
          )}

          {/* Lista de archivos */}
          <div>
            <p className="mb-2 text-xs font-medium text-fg-muted">Archivos de respaldo ({backupFiles.length})</p>
            {backupLoading ? (
              <p className="text-sm text-fg-subtle">Cargando…</p>
            ) : backupFiles.length === 0 ? (
              <p className="rounded-md border border-dashed border-line px-3 py-4 text-center text-sm text-fg-subtle">
                No hay respaldos todavía. Crea uno con el botón &quot;Crear respaldo ahora&quot;.
              </p>
            ) : (
              <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
              {backupFiles.map((f) => (
              <div key={f.name} className="flex items-center justify-between rounded-md border border-line bg-surface/40 px-3 py-2">
              <div className="min-w-0">
              <p className="truncate text-sm font-medium text-fg">{f.name}</p>
              <p className="text-caption text-fg-subtle">
              {formatBytes(f.size)} · {new Date(f.mtime).toLocaleString('es-MX')}
              </p>
              </div>
              <div className="flex items-center gap-1.5">
              <button
              onClick={() => openRestoreConfirm(f.name)}
              className="flex h-8 items-center gap-1 rounded-md border border-danger-300 px-2 text-xs font-medium text-danger-700 transition-colors hover:bg-danger-50"
              title="Restaurar la base de datos desde este respaldo (borra los datos actuales)"
              >
              <ArchiveRestore className="h-4 w-4" /> Restaurar
              </button>
              <a
              href={`/api/backup?download=${encodeURIComponent(f.name)}`}
              className="flex h-8 w-8 items-center justify-center rounded-md border border-line-strong text-fg-muted transition-colors hover:bg-line hover:text-fg"
              title="Descargar respaldo"
              >
              <Download className="h-4 w-4" />
              </a>
              </div>
              </div>
              ))}
              </div>
            )}
          </div>

          {/* Importar un respaldo JSON desde archivo */}
 <div className="space-y-2 rounded-lg border border-line bg-surface/40 p-3">
 <Label className="text-xs text-fg-muted">Importar respaldo desde archivo (.json)</Label>
 <p className="text-caption text-fg-subtle">
 Restaura la base de datos desde un archivo <code>backup-*.json</code> (otro equipo, USB, nube).
 Reemplaza TODOS los datos actuales, igual que «Restaurar».
 </p>
 <div className="flex flex-wrap items-center gap-2">
 <input
 ref={importBackupInputRef}
 type="file"
 accept=".json"
 className="hidden"
 onChange={(e) => { setImportBackupFile(e.target.files?.[0] ?? null); setImportBackupConfirm(''); }}
 />
 <Button variant="outline" size="sm" onClick={() => importBackupInputRef.current?.click()} className="border-line text-fg-muted">
 <Upload className="mr-1.5 h-4 w-4" /> Elegir archivo de respaldo
 </Button>
 {importBackupFile && <span className="text-xs text-fg-muted">{importBackupFile.name}</span>}
 </div>
 {importBackupFile && (
 <div className="space-y-2">
 <Label htmlFor="import-backup-confirm" className="text-xs text-fg-muted">
 Escribe <span className="font-semibold text-danger-700">RESTAURAR</span> para habilitar el botón
 </Label>
 <div className="flex flex-wrap items-center gap-2">
 <Input
 id="import-backup-confirm"
 value={importBackupConfirm}
 onChange={(e) => setImportBackupConfirm(e.target.value)}
 placeholder="RESTAURAR"
 className="h-9 max-w-xs border-line-strong bg-surface text-fg"
 autoComplete="off"
 />
 <Button
 size="sm"
 onClick={() => void handleImportBackupJson()}
 disabled={importBackupConfirm !== 'RESTAURAR' || importBackupRunning}
 className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
 >
 {importBackupRunning ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <ArchiveRestore className="mr-1.5 h-4 w-4" />}
 {importBackupRunning ? 'Restaurando…' : 'Importar y restaurar'}
 </Button>
 </div>
 </div>
 )}
 </div>
 </CardContent>

 {/* Diálogo de restauración */}
          <Dialog open={restoreFile !== null} onOpenChange={(o) => { if (!o) { setRestoreFile(null); setRestoreConfirmText(''); } }}>
          <DialogContent className="border-danger-300 bg-surface-2 text-fg sm:max-w-md">
          <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-danger-700">
          <TriangleAlert className="h-5 w-5" /> Restaurar base de datos
          </DialogTitle>
          <DialogDescription className="text-fg-muted">
          Se <span className="font-semibold text-danger-700">borrarán TODOS los datos actuales</span> (productos,
          ventas, clientes, usuarios, configuración…) y se reemplazarán por el contenido del respaldo
          <span className="font-medium text-fg"> {restoreFile}</span>.
          </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
          <Label htmlFor="restore-confirm" className="text-xs text-fg-muted">
          Escribe <span className="font-semibold text-danger-700">RESTAURAR</span> para habilitar el botón
          </Label>
          <Input
          id="restore-confirm"
          value={restoreConfirmText}
          onChange={(e) => setRestoreConfirmText(e.target.value)}
          placeholder="RESTAURAR"
          className="border-line-strong bg-surface text-fg"
          autoComplete="off"
          />
          </div>
          <DialogFooter>
          <Button variant="outline" onClick={() => { setRestoreFile(null); setRestoreConfirmText(''); }} className="border-line-strong">
          Cancelar
          </Button>
          <Button
          onClick={handleRestore}
          disabled={restoreConfirmText !== 'RESTAURAR' || restoreRunning}
          className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
          {restoreRunning ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ArchiveRestore className="mr-2 h-4 w-4" />}
          {restoreRunning ? 'Restaurando…' : 'Restaurar todo'}
          </Button>
          </DialogFooter>
          </DialogContent>
          </Dialog>
          </Card>

          {/* Exportar a CSV (inventario y finanzas) */}
 <Card className="border-line bg-surface-2/50">
 <CardHeader>
 <CardTitle className="flex items-center gap-2 text-lg text-fg">
 <FileSpreadsheet className="h-5 w-5 text-ok-700" />
 Exportar a CSV (para Excel u otros programas)
 </CardTitle>
 <CardDescription className="text-fg-muted">
 Descargas en CSV de las tablas del sistema. No sustituyen al respaldo JSON: son para trabajar fuera del POS.
 </CardDescription>
 </CardHeader>
 <CardContent className="flex flex-wrap gap-2">
 {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- descarga de API, no una página */}
 <a
 href="/api/products/export?format=csv"
 className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line-strong px-3 text-sm text-fg-muted hover:bg-line hover:text-fg"
 >
 <Download className="h-4 w-4" /> Inventario (CSV)
 </a>
 <a
 href="/api/finance/csv"
 className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line-strong px-3 text-sm text-fg-muted hover:bg-line hover:text-fg"
 >
 <Download className="h-4 w-4" /> Movimientos de finanzas (CSV)
 </a>
 <span className="basis-full text-caption text-fg-subtle">
 Ventas y pedidos tienen su propio botón CSV en sus ventanas (Ventas, Pedidos).
 </span>
 </CardContent>
 </Card>

 {/* Bloque: importar desde otros programas */}
 <div className="flex items-center gap-3 pt-2">
 <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-warn-500/15">
 <Upload className="h-4.5 w-4.5 text-warn-700" />
 </span>
 <div>
 <h2 className="text-body font-semibold text-fg">Importar desde otros programas</h2>
 <p className="text-small text-fg-muted">Solo archivos .dbf (Aspel) y .csv de otros sistemas. El respaldo del propio POS se importa en el bloque de arriba.</p>
 </div>
 </div>

 {!importResult ? (
        <>
          {/* Step 1: File Upload */}
          <Card className="border-line bg-surface-2/50">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg text-fg">
                <Upload className="h-5 w-5 text-brand" />
                1. Selecciona el archivo
              </CardTitle>
                <CardDescription className="text-fg-muted">
                    Arrastra un archivo .DBF (Aspel) o .CSV de otro programa, o haz clic para seleccionarlo
                  </CardDescription>
            </CardHeader>
            <CardContent>
              <div
                onDrop={handleDrop}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onClick={() => fileInputRef.current?.click()}
                className={cn(
                  'flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed p-12 transition-colors',
                  dragOver
                    ? 'border-brand bg-brand/10'
                    : 'border-line-strong bg-surface-2/30 hover:border-fg-subtle',
                  file && 'border-brand/50 bg-brand/5'
                )}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".dbf,.csv"
                  className="hidden"
                  onChange={(e) => handleFileSelect(e.target.files?.[0] ?? null)}
                />

                {loading ? (
                  <Loader2 className="h-10 w-10 animate-spin text-brand" />
                ) : file ? (
                  <>
                    <FileSpreadsheet className="h-10 w-10 text-brand" />
                    <p className="mt-3 text-sm font-medium text-fg">{file.name}</p>
                    <p className="text-xs text-fg-subtle">{(file.size / 1024).toFixed(1)} KB</p>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="mt-2 text-xs text-fg-subtle hover:text-danger-700"
                      onClick={(e) => { e.stopPropagation(); resetAll(); }}
                    >
                      Quitar archivo
                    </Button>
                  </>
                ) : (
                  <>
                    <Upload className="h-10 w-10 text-fg-subtle" />
                    <p className="mt-3 text-sm font-medium text-fg-muted">
                      Arrastra o haz clic para subir
                    </p>
                        <p className="mt-1 text-caption text-fg-subtle">Solo .dbf (Aspel SAE/INVENTARIOS) y .csv</p>
                  </>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Step 2: Entity Type & Preview */}
          {preview && (
            <>
              <Card className="border-line bg-surface-2/50">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-lg text-fg">
                    <Database className="h-5 w-5 text-brand" />
                    2. Configura la importación
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {/* Entity type */}
                  <div className="space-y-2">
                    <Label className="text-fg-muted">Tipo de datos a importar</Label>
                    <Select value={entityType} onValueChange={setEntityType}>
                      <SelectTrigger className="w-full border-line-strong bg-surface-2 text-fg">
                        <SelectValue placeholder="Selecciona tipo" />
                      </SelectTrigger>
                      <SelectContent className="border-line-strong bg-surface-2 text-fg">
                        {ENTITY_TYPES.map((t) => (
                          <SelectItem key={t.value} value={t.value}>
                            {t.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Options */}
                  <div className="space-y-3 rounded-lg bg-surface-2/40 p-4">
                    <p className="text-sm font-medium text-fg-muted">Opciones</p>
                    <div className="flex items-center justify-between">
                      <Label className="text-sm text-fg-muted">Actualizar registros existentes</Label>
                      <Switch
                        checked={options.updateExisting}
                        onCheckedChange={(v) => setOptions(o => ({ ...o, updateExisting: v }))}
                      />
                    </div>
                    {entityType === 'products' && (
                      <div className="flex items-center justify-between gap-4">
                        <div className="space-y-0.5">
                          <Label className="text-sm text-fg-muted">Actualizar por</Label>
                          <p className="text-caption text-fg-subtle">
                            Criterio para reemplazar un producto del inventario: mismo código de barras o mismo nombre.
                          </p>
                        </div>
                        <Select
                          value={options.matchBy}
                          onValueChange={(v) => setOptions(o => ({ ...o, matchBy: v }))}
                        >
                          <SelectTrigger className="w-44 border-line-strong bg-surface-2 text-fg">
                            <SelectValue placeholder="Criterio" />
                          </SelectTrigger>
                          <SelectContent className="border-line-strong bg-surface-2 text-fg">
                            <SelectItem value="barcode">Código de barras</SelectItem>
                            <SelectItem value="name">Nombre del producto</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <Label className="text-sm text-fg-muted">Crear proveedores faltantes automáticamente</Label>
                      <Switch
                        checked={options.createMissingSuppliers}
                        onCheckedChange={(v) => setOptions(o => ({ ...o, createMissingSuppliers: v }))}
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <Label className="text-sm text-fg-muted">Crear departamentos faltantes automáticamente</Label>
                      <Switch
                        checked={options.createMissingDepartments}
                        onCheckedChange={(v) => setOptions(o => ({ ...o, createMissingDepartments: v }))}
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Preview Table */}
              <Card className="border-line bg-surface-2/50">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-lg text-fg">
                    <Table2 className="h-5 w-5 text-brand" />
                    3. Vista previa
                  </CardTitle>
                  <CardDescription className="text-fg-muted">
                    {preview.totalRows.toLocaleString()} filas · Mostrando primeras {Math.min(preview.previewRows.length, 10)} filas
                  </CardDescription>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-line">
                        <th className="py-2 pr-4 text-xs font-medium text-fg-subtle">#</th>
                        {preview.columns.map((col) => (
                          <th key={col} className="px-2 py-2 text-xs font-medium text-fg-subtle">
                            {col}
                            {ASPEL_AUTO_MAP[col.toLowerCase()] && (
                              <Badge variant="outline" className="ml-1 border-brand-strong bg-brand/30 text-caption text-brand">
                                auto
                              </Badge>
                            )}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {preview.previewRows.slice(0, 10).map((row, i) => (
                        <tr key={i} className="border-b border-surface-2 hover:bg-surface-2/50">
                          <td className="py-2 pr-4 text-xs text-line-strong">{i + 1}</td>
                          {preview.columns.map((col) => (
                            <td key={col} className="max-w-[200px] truncate px-2 py-2 text-fg-muted">
                              {String(row[col] ?? '')}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </CardContent>
              </Card>

              {/* Step 4: Field Mapping */}
              <Card className="border-line bg-surface-2/50">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-lg text-fg">
                    <Settings2 className="h-5 w-5 text-brand" />
                    4. Mapeo de campos
                  </CardTitle>
                  <CardDescription className="text-fg-muted">
                    Asigna las columnas del archivo a los campos del sistema
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {preview.columns.map((col) => {
                    const mapping = fieldMappings.find(m => m.sourceField === col);
                    const currentTarget = mapping?.targetField || '';
                    const fieldOpts = FIELD_OPTIONS[entityType] || [];

                    return (
                      <div key={col} className="flex items-center gap-3 rounded-lg bg-surface-2/40 p-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-fg">{col}</p>
                          <p className="text-xs text-fg-subtle">
                            {ASPEL_AUTO_MAP[col.toLowerCase()]?.note || 'columna del archivo'}
                          </p>
                        </div>
                        <ArrowLeft className="h-4 w-4 flex-shrink-0 text-line-strong" />
                        <Select
                          value={currentTarget}
                          onValueChange={(val) => {
                            if (val) updateMapping(col, val);
                            else removeMapping(col);
                          }}
                        >
                          <SelectTrigger className={cn(
                            'w-56 border-line-strong bg-surface-2 text-fg',
                            currentTarget && 'border-brand-strong'
                          )}>
                            <SelectValue placeholder="— No mapear —" />
                          </SelectTrigger>
                          <SelectContent className="border-line-strong bg-surface-2 text-fg">
                            <SelectItem value="__none__">— No mapear —</SelectItem>
                            {fieldOpts.map((opt) => (
                              <SelectItem key={opt.value} value={opt.value}>
                                {opt.label} {opt.required ? '*' : ''}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {mapping && (
                          <Badge className="bg-brand/15 text-brand-strong border-brand-strong">
                            <Check className="mr-1 h-3 w-3" />
                            {fieldOpts.find(f => f.value === currentTarget)?.label || currentTarget}
                          </Badge>
                        )}
                      </div>
                    );
                  })}

                  {/* Validate required fields */}
                  {(() => {
                    const requiredFields = FIELD_OPTIONS[entityType].filter(f => f.required).map(f => f.value);
                    const mappedTargets = fieldMappings.map(m => m.targetField);
                    const missingRequired = requiredFields.filter(f => !mappedTargets.includes(f));
                    if (missingRequired.length > 0) {
                      return (
                        <div className="flex items-center gap-2 rounded-lg border border-warn-700/50 bg-warn-900/20 p-3 text-sm text-warn-700">
                          <AlertCircle className="h-4 w-4 flex-shrink-0" />
                          <span>
                            Campos requeridos faltantes:{' '}
                            {missingRequired.map(f => {
                              const opt = FIELD_OPTIONS[entityType].find(o => o.value === f);
                              return opt?.label || f;
                            }).join(', ')}
                          </span>
                        </div>
                      );
                    }
                    return null;
                  })()}
                </CardContent>
              </Card>

              {/* Import button */}
              <div className="flex justify-end gap-3">
                <Button variant="outline" onClick={resetAll} className="border-line text-fg-muted">
                  Cancelar
                </Button>
                <Button
                  onClick={handleImport}
                  disabled={importing || fieldMappings.length === 0}
                  className="bg-primary text-primary-foreground hover:bg-primary/90"
                >
                  {importing ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Importando...
                    </>
                  ) : (
                    <>
                      <Play className="mr-2 h-4 w-4" />
                      Iniciar importación
                    </>
                  )}
                </Button>
              </div>

              {importing && (
                <div className="space-y-2">
                  <Progress value={importProgress} className="h-2 bg-line [&>div]:bg-brand" />
                  <p className="text-center text-xs text-fg-subtle">Procesando datos...</p>
                </div>
              )}
            </>
          )}
        </>
      ) : (
        /* Results */
        <Card className="border-line bg-surface-2/50">
          <CardHeader>
            <CardTitle className="text-lg text-fg"> Resultado de importación</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <div className="rounded-lg bg-surface-2/50 p-4 text-center">
                <p className="text-3xl font-semibold text-brand">{importResult.imported}</p>
                <p className="mt-1 text-xs text-fg-muted">Importados</p>
              </div>
              <div className="rounded-lg bg-surface-2/50 p-4 text-center">
                <p className="text-3xl font-semibold text-info-b-700">{importResult.updated}</p>
                <p className="mt-1 text-xs text-fg-muted">Actualizados</p>
              </div>
              <div className="rounded-lg bg-surface-2/50 p-4 text-center">
                <p className="text-3xl font-semibold text-fg-muted">{importResult.skipped}</p>
                <p className="mt-1 text-xs text-fg-muted">Saltados</p>
              </div>
              <div className="rounded-lg bg-surface-2/50 p-4 text-center">
                <p className={cn('text-3xl font-semibold', importResult.errors > 0 ? 'text-danger-700' : 'text-fg-muted')}>
                  {importResult.errors}
                </p>
                <p className="mt-1 text-xs text-fg-muted">Errores</p>
              </div>
            </div>

            {importResult.errorDetails.length > 0 && (
              <div className="rounded-lg border border-danger-800/50 bg-danger-900/20 p-4">
                <p className="mb-2 text-sm font-medium text-danger-700">
                  Detalles de errores ({importResult.errorDetails.length})
                </p>
                <div className="max-h-40 space-y-1 overflow-y-auto">
                  {importResult.errorDetails.slice(0, 20).map((err, i) => (
                    <p key={i} className="text-xs text-danger-700">{err}</p>
                  ))}
                </div>
              </div>
            )}

            <div className="flex gap-3">
              <Button onClick={resetAll} className="bg-primary text-primary-foreground hover:bg-primary/90">
                <Upload className="mr-2 h-4 w-4" />
                Importar otro archivo
              </Button>
              <Button variant="outline" onClick={() => router.push('/products')} className="border-line text-fg-muted">
                Ver productos
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Delete all inventory modal */}
      <Dialog open={showDeleteModal} onOpenChange={setShowDeleteModal}>
        <DialogContent className="border-line bg-surface-2 text-fg">
          <DialogHeader>
            <DialogTitle className="text-danger-700 flex items-center gap-2">
              <Trash2 className="h-5 w-5" />
              Eliminar todo el inventario
            </DialogTitle>
            <DialogDescription className="text-fg-muted">
              Esta accion eliminara TODO el negocio: productos, ventas, reembolsos,
              pedidos a proveedores, clientes, movimientos de caja y reportes de turno.
              Se conservan usuarios, métodos de pago, departamentos y proveedores.
              Esta operacion NO se puede deshacer.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-4">
            <div className="rounded-lg border border-danger-800/50 bg-danger-900/20 p-3 text-sm text-danger-700">
              Se requiere la contrasena de un administrador para confirmar.
            </div>
            <div className="space-y-2">
              <Label htmlFor="deletePassword">Contrasena de administrador</Label>
              <Input
                id="deletePassword"
                type="password"
                placeholder="Ingresa tu contraseña"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleDeleteAll(); }}
                className="border-line-strong bg-surface text-fg"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setShowDeleteModal(false); setDeletePassword(''); }} className="border-line-strong text-fg-muted">
              Cancelar
            </Button>
            <Button onClick={handleDeleteAll} disabled={deleting || !deletePassword} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {deleting ? (
                <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Eliminando...</>
              ) : (
                'Confirmar eliminacion'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Ruta original: renderiza la misma sección
export default function ImportPage() {
	return <ImportSection />;
}
