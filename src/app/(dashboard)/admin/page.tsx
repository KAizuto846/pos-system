'use client';

// Administración — panel central de configuración (solo ADMIN).
// Reúne ajustes que viven en AppSetting y no tienen hogar en otras ventanas.
// Tarjetas: 1) horas entre aperturas de caja, 2) escape por palabra clave,
// 3) Importar datos (desplegable), 4) Sincronización (desplegable).

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Hourglass, Save, Info, KeyRound, Power, Upload, RefreshCw, Mail, ChevronDown, ChevronUp, Bot, Award, Tag, LayoutList } from 'lucide-react';
import { ImportSection } from '../importar/page';
import { SyncSection } from '../sync/page';
import { EmailReportSection } from './email-report-section';
import { AiConfigSection } from './ia-config-section';
import { NivelesSection } from './niveles-section';
import { DescuentosSection } from './descuentos-section';
import { CashierWindowsSection } from './cashier-windows-section';
import { Button } from '@/components/ui/button';
import DashboardWidgetsSection from './dashboard-widgets-section';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import {
 Card,
 CardHeader,
 CardTitle,
 CardDescription,
 CardContent,
} from '@/components/ui/card';

// Sección desplegable reutilizable dentro de Administración
function CollapsibleSection({
 title,
 icon: Icon,
 description,
 summary,
 children,
 defaultOpen = false,
 id,
}: {
 title: string;
 icon: React.ComponentType<{ className?: string }>;
 description: string;
 summary?: string;
 children: React.ReactNode;
 defaultOpen?: boolean;
 id?: string;
}) {
 const [open, setOpen] = useState(defaultOpen);
 return (
 <Card id={id} className="scroll-mt-24">
 <button
 type="button"
 onClick={() => setOpen(!open)}
 className="flex w-full items-center justify-between gap-3 px-6 py-4 text-left"
 aria-expanded={open}
 >
 <div className="flex min-w-0 items-center gap-3">
 <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-strong/10">
 <Icon className="h-4.5 w-4.5 text-brand-strong" />
 </div>
 <div className="min-w-0">
 <CardTitle className="text-body font-semibold text-fg">{title}</CardTitle>
 <p className="truncate text-small text-fg-muted">{description}</p>
 </div>
 </div>
 <div className="flex shrink-0 items-center gap-2">
 {!open && summary && (
 <span className="hidden max-w-[260px] truncate text-small text-fg-subtle xl:block">{summary}</span>
 )}
 {open ? (
 <ChevronUp className="h-5 w-5 shrink-0 text-fg-muted" />
 ) : (
 <ChevronDown className="h-5 w-5 shrink-0 text-fg-muted" />
 )}
 </div>
 </button>
 {open && <div className="border-t border-line p-6 pt-4">{children}</div>}
 </Card>
 );
}

interface CashOpeningState {
 required: boolean;
 hours: number;
 lastCashOpening: string | null;
}

interface CashEscapeState {
 enabled: boolean;
 keyword: string;
}

function formatLastOpening(iso: string | null): string {
 if (!iso) return 'Nunca ha registrado apertura';
 try {
 const d = new Date(iso);
 return d.toLocaleString('es-MX', {
 day: '2-digit',
 month: 'short',
 year: 'numeric',
 hour: '2-digit',
 minute: '2-digit',
 });
 } catch {
 return iso ?? '';
 }
}

export default function AdminPage() {
 const [loading, setLoading] = useState(true);
 const [saving, setSaving] = useState(false);
 const [hours, setHours] = useState<string>('');
 const [savedHours, setSavedHours] = useState<number | null>(null);
 const [lastOpening, setLastOpening] = useState<string | null>(null);
 const [required, setRequired] = useState(false);

 // Escape de caja
 const [escapeLoading, setEscapeLoading] = useState(true);
 const [escapeSaving, setEscapeSaving] = useState(false);
 const [escapeEnabled, setEscapeEnabled] = useState(false);
 const [escapeKeyword, setEscapeKeyword] = useState('');
 const [savedEscape, setSavedEscape] = useState<{ enabled: boolean; keyword: string } | null>(null);

 const load = useCallback(async () => {
 setLoading(true);
 setEscapeLoading(true);
 try {
 const res = await fetch('/api/cash-opening');
 if (!res.ok) throw new Error();
 const data: CashOpeningState = await res.json();
 setHours(String(data.hours));
 setSavedHours(data.hours);
 setLastOpening(data.lastCashOpening);
 setRequired(data.required);
 } catch {
 toast.error('Error al cargar la configuración');
 } finally {
 setLoading(false);
 }
 try {
 const res = await fetch('/api/cash-escape');
 if (!res.ok) throw new Error();
 const data: CashEscapeState = await res.json();
 setEscapeEnabled(data.enabled);
 setEscapeKeyword(data.keyword);
 setSavedEscape({ enabled: data.enabled, keyword: data.keyword });
 } catch {
 toast.error('Error al cargar el escape de caja');
 } finally {
 setEscapeLoading(false);
 }
 }, []);

 useEffect(() => {
 load();
 }, [load]);

 const handleSave = async (e: React.FormEvent) => {
 e.preventDefault();
 const parsed = Number(hours);
 if (!Number.isFinite(parsed) || parsed < 1 || parsed > 720) {
 toast.error('Las horas deben estar entre 1 y 720');
 return;
 }
 setSaving(true);
 try {
 const res = await fetch('/api/cash-opening', {
 method: 'PUT',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ hours: parsed }),
 });
 const data = await res.json().catch(() => ({}));
 if (!res.ok) {
 toast.error(data.error || 'Error al guardar');
 return;
 }
 setSavedHours(parsed);
 toast.success(`Frecuencia guardada: cada ${parsed} h`);
 } catch {
 toast.error('Error al guardar');
 } finally {
 setSaving(false);
 }
 };

 const handleSaveEscape = async (nextEnabled: boolean, nextKeyword: string) => {
 setEscapeSaving(true);
 try {
 const res = await fetch('/api/cash-escape', {
 method: 'PUT',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ enabled: nextEnabled, keyword: nextKeyword }),
 });
 const data = await res.json().catch(() => ({}));
 if (!res.ok) {
 toast.error(data.error || 'Error al guardar');
 return;
 }
 setEscapeEnabled(nextEnabled);
 setEscapeKeyword(nextKeyword);
 setSavedEscape({ enabled: nextEnabled, keyword: nextKeyword });
 toast.success(
 nextEnabled ? 'Escape activado con la palabra clave' : 'Escape desactivado'
 );
 } catch {
 toast.error('Error al guardar');
 } finally {
 setEscapeSaving(false);
 }
 };

 const dirty = savedHours !== null && Number(hours) !== savedHours;
 const escapeDirty =
 savedEscape !== null &&
 (escapeEnabled !== savedEscape.enabled ||
 (escapeEnabled && escapeKeyword.trim() !== savedEscape.keyword));

 return (
 <div className="mx-auto max-w-3xl space-y-6">
 <div>
 <h1 className="text-h1 font-semibold tracking-tight text-fg">Administración</h1>
 <p className="mt-1 text-body text-fg-muted">
  Configuración del sistema. Los cambios se aplican de inmediato a todos los usuarios.
  </p>
  </div>

  {/* G3.6: índice de secciones con scroll suave */}
  <nav aria-label="Secciones de administración" className="flex flex-wrap gap-1.5 rounded-xl border border-line bg-surface-2/70 p-2">
  {[
 ['sec-caja', 'Inicio de caja'],
 ['sec-escape', 'Palabra clave'],
  ['sec-ia', 'Agente IA'],
  ['sec-niveles', 'Niveles'],
  ['sec-descuentos', 'Descuentos'],
 ['sec-widgets', 'Widgets del dashboard'],
  ['sec-ventanas', 'Ventanas del cajero'],
  ['sec-importar', 'Datos y respaldos'],
  ['sec-reportes', 'Reportes por correo'],
  ['sec-sync', 'Sincronización'],
  ].map(([id, label]) => (
  <a
  key={id}
  href={`#${id}`}
  className="rounded-full px-3 py-1 text-small text-fg-muted transition-colors hover:bg-line hover:text-fg"
  >
  {label}
  </a>
  ))}
  </nav>

 {/* ── Apertura de caja: frecuencia ── */}
 <Card id="sec-caja">
 <CardHeader>
 <CardTitle className="flex items-center gap-2 text-lg text-fg">
 <Hourglass className="h-5 w-5 text-primary" />
 Inicio de caja obligatorio
 </CardTitle>
 <CardDescription>
 Cada cuántas horas se les exige a los usuarios registrar la apertura de caja
 antes de usar el sistema.
 </CardDescription>
 </CardHeader>
 <CardContent>
 {loading ? (
 <div className="space-y-3">
 <Skeleton className="h-10 w-full" />
 <Skeleton className="h-4 w-2/3" />
 </div>
 ) : (
 <form onSubmit={handleSave} className="space-y-4">
 <div className="flex flex-wrap items-end gap-4">
 <div className="w-32 space-y-2">
 <Label htmlFor="cash-hours">Horas</Label>
 <Input
 id="cash-hours"
 type="number"
 min={1}
 max={720}
 step={1}
 value={hours}
 onChange={(e) => setHours(e.target.value)}
 inputMode="numeric"
 />
 </div>
 <Button type="submit" disabled={saving || !dirty} className="gap-2">
 <Save className="h-4 w-4" />
 {saving ? 'Guardando…' : 'Guardar'}
 </Button>
 {dirty && (
 <Badge variant="outline" className="text-warn-700 ring-warn-300">
 Sin guardar
 </Badge>
 )}
 </div>

 <div className="flex items-start gap-2 rounded-lg border border-line bg-canvas p-3 text-small text-fg-muted">
 <Info className="mt-0.5 h-4 w-4 shrink-0 text-info-600" />
 <div className="space-y-1">
 <p>
 Valor actual: <span className="font-semibold text-fg">cada {savedHours} h</span>{' '}
 · Rango permitido: 1–720 h.
 </p>
 <p>
 Tu última apertura:{' '}
 <span className="font-medium text-fg">{formatLastOpening(lastOpening)}</span>
 {required && (
 <span className="ml-2 text-danger-600">
 (te toca registrar apertura)
 </span>
 )}
 </p>
 <p className="text-fg-subtle">
 Al pasar ese tiempo sin abrir caja, el sistema bloquea la pantalla con el
 modal de apertura hasta que se registre el dinero inicial.
 </p>
 </div>
 </div>
 </form>
 )}
 </CardContent>
 </Card>

 {/* ── Apertura de caja: escape por palabra clave ── */}
 <Card id="sec-escape">
 <CardHeader>
 <CardTitle className="flex items-center gap-2 text-lg text-fg">
 <KeyRound className="h-5 w-5 text-primary" />
 Palabra clave de escape
 </CardTitle>
 <CardDescription>
 Permite desbloquear el modal de apertura de caja con una palabra secreta,
 sin registrar dinero.
 </CardDescription>
 </CardHeader>
 <CardContent>
 {escapeLoading ? (
 <div className="space-y-3">
 <Skeleton className="h-10 w-full" />
 <Skeleton className="h-4 w-2/3" />
 </div>
 ) : (
 <div className="space-y-4">
 <div className="flex items-center justify-between gap-4">
 <div className="space-y-0.5">
 <p className="text-body font-medium text-fg">
 {escapeEnabled ? 'Activado' : 'Desactivado'}
 </p>
 <p className="text-small text-fg-muted">
 {escapeEnabled
 ? 'El modal ofrece la opción "Tengo una palabra clave" y la valida en el servidor.'
 : 'El modal queda totalmente bloqueado hasta abrir caja.'}
 </p>
 </div>
 <Switch
 checked={escapeEnabled}
 onCheckedChange={(checked) => {
 setEscapeEnabled(checked);
 if (!checked) setEscapeKeyword(savedEscape?.keyword ?? escapeKeyword);
 }}
 disabled={escapeSaving}
 aria-label="Activar o desactivar palabra clave de escape"
 />
 </div>

 {escapeEnabled && (
 <div className="space-y-2">
 <Label htmlFor="cash-escape-keyword">Palabra clave</Label>
 <Input
 id="cash-escape-keyword"
 type="text"
 value={escapeKeyword}
 onChange={(e) => setEscapeKeyword(e.target.value)}
 placeholder="Ej. albahaca"
 maxLength={40}
 autoComplete="off"
 className="max-w-sm"
 />
 <p className="text-small text-fg-subtle">
 Sin espacios · 3–40 caracteres. No distingue mayúsculas. Se comparte
 solo con quien deba tenerla.
 </p>
 </div>
 )}

 <Button
 onClick={() => handleSaveEscape(escapeEnabled, escapeKeyword.trim())}
 disabled={escapeSaving || !escapeDirty || (escapeEnabled && escapeKeyword.trim().length < 3)}
 className="gap-2"
 >
 <Power className="h-4 w-4" />
 {escapeSaving ? 'Guardando…' : 'Guardar escape'}
 </Button>

 <div className="flex items-start gap-2 rounded-lg border border-line bg-canvas p-3 text-small text-fg-muted">
 <Info className="mt-0.5 h-4 w-4 shrink-0 text-info-600" />
 <p>
 Cada uso de la palabra clave queda{' '}
 <span className="font-medium text-fg">registrado en la auditoría</span> con el
 usuario y la hora. Desactivar la función la oculta del modal de todos los
 usuarios al instante.
 </p>
 </div>
 </div>
 )}
 </CardContent>
 </Card>

 {/* ── Agente de IA: proveedor compatible con OpenAI ── */}
 <CollapsibleSection
 id="sec-ia"
 summary="Proveedor, modelo y API key"
 title="Agente de IA — proveedor"
 icon={Bot}
 description="URL compatible con OpenAI, modelo y API key del agente y de las imágenes de publicidad"
 >
 <AiConfigSection />
 </CollapsibleSection>

 {/* ── Niveles de cliente ── */}
 <CollapsibleSection
 id="sec-niveles"
 summary="Umbrales y descuentos por nivel"
 title="Niveles de cliente"
 icon={Award}
 description="Umbrales, % de descuento y tope de margen por nivel"
 >
 <NivelesSection />
 </CollapsibleSection>

 {/* ── Descuentos ── */}
 <CollapsibleSection
 id="sec-descuentos"
 summary="Reglas, cupones y uso del mes"
 title="Descuentos"
 icon={Tag}
 description="Reglas de descuento, cupones y su uso del mes"
 >
 <DescuentosSection />
 </CollapsibleSection>

 {/* ── Ventanas visibles para el cajero ── */}
 <CollapsibleSection
 id="sec-ventanas"
 summary="Permisos por rol y ventana"
 title="Ventanas visibles para el cajero"
 icon={LayoutList}
 description="Elige qué ventanas puede abrir el cajero desde su menú"
 >
 <CashierWindowsSection />
 </CollapsibleSection>

 {/* ── Importar datos (desplegable) ── */}
 <CollapsibleSection
 id="sec-importar"
 summary="DBF, CSV, Excel o JSON"
 title="Importar datos"
 icon={Upload}
 description="Cargar productos, proveedores y departamentos desde DBF, CSV, Excel o JSON"
 >
 <ImportSection />
 </CollapsibleSection>

 {/* ── Reportes por correo (desplegable) ── */}
 <CollapsibleSection
 id="sec-widgets"
 summary="Elige y ordena los bloques del tablero"
 title="Widgets del dashboard"
 icon={LayoutList}
 description="Activa o desactiva los bloques que se muestran en el tablero de todos los usuarios"
 >
 <DashboardWidgetsSection />
 </CollapsibleSection>

 <CollapsibleSection
 id="sec-reportes"
 summary="Cortes automáticos por correo"
 title="Reportes por correo"
 icon={Mail}
 description="Envío automático de cortes de turno (CSV + imagen) a tu correo, con la frecuencia y periodo que elijas"
 >
 <EmailReportSection />
 </CollapsibleSection>

 {/* ── Sincronización (desplegable) ── */}
 <CollapsibleSection
 id="sec-sync"
 summary="Dispositivos, relay y acceso remoto"
 title="Sincronización"
 icon={RefreshCw}
 description="Estado de sincronización entre dispositivos, relay y acceso desde el teléfono"
 >
 <SyncSection />
 </CollapsibleSection>
 </div>
 );
}