'use client';

// Proveedores + frecuencia de visita/pedido (para el calendario):
// - "Cada X días" → eventos recurrentes en el calendario
// - "Fechas fijas del mes" (ej. 1 y 15)
// - "No definitivo" → solo nota libre, no genera fechas

import { useState, useEffect, useMemo } from 'react';
import toast from 'react-hot-toast';
import { baseOccurrences, addDaysKey } from '@/lib/supplier-visits';
import { Plus, Pencil, Trash2, CalendarDays, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
 Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from '@/components/ui/select';
import {
 Table,
 TableHeader,
 TableBody,
 TableRow,
 TableHead,
 TableCell,
} from '@/components/ui/table';
import {
 Card,
 CardHeader,
 CardTitle,
 CardContent,
} from '@/components/ui/card';
import {
 Dialog,
 DialogTrigger,
 DialogContent,
 DialogHeader,
 DialogFooter,
 DialogTitle,
 DialogDescription,
 DialogClose,
} from '@/components/ui/dialog';

interface Supplier {
 id: number;
 name: string;
 contact: string;
 phone: string;
 email: string;
 active: boolean;
 frequencyType: string;
 frequencyDays: number | null;
 frequencyDates: string | null;
 frequencyNote: string | null;
 frequencyAnchorDate: string | null;
}

const FREQ_LABELS: Record<string, string> = {
 none: 'Sin frecuencia',
 days: 'Cada X días',
 dates: 'Fechas del mes',
 unsure: 'No definitivo',
};

function freqText(s: Supplier): string {
 if (s.frequencyType === 'days' && s.frequencyDays) {
   const since = s.frequencyAnchorDate
     ? ` · desde ${formatDay(s.frequencyAnchorDate)}`
     : '';
   return `Cada ${s.frequencyDays} días${since}`;
 }
 if (s.frequencyType === 'dates' && s.frequencyDates) return `Días ${s.frequencyDates} de cada mes`;
 if (s.frequencyType === 'unsure') return 'No definitivo';
 return 'Sin frecuencia';
}

function formatDay(iso: string): string {
 const [y, m, d] = iso.slice(0, 10).split('-');
 return `${d}/${m}/${y}`;
}

function todayKey(): string {
 const d = new Date();
 return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function SuppliersContent() {
 const [suppliers, setSuppliers] = useState<Supplier[]>([]);
 // FEAT-02: filtros combinables (búsqueda + estado + frecuencia).
 const [searchQuery, setSearchQuery] = useState('');
 const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
 const [freqFilter, setFreqFilter] = useState('all');
 const filteredSuppliers = useMemo(() => {
 const q = searchQuery.trim().toLowerCase();
 return suppliers.filter((sp) => {
 if (statusFilter === 'active' && !sp.active) return false;
 if (statusFilter === 'inactive' && sp.active) return false;
 if (freqFilter !== 'all') {
 const ft = sp.frequencyType && sp.frequencyType !== 'none' ? sp.frequencyType : 'none';
 if (ft !== freqFilter) return false;
 }
 if (!q) return true;
 return [sp.name, sp.contact, sp.phone, sp.email].some((v) => (v || '').toLowerCase().includes(q));
 });
 }, [suppliers, searchQuery, statusFilter, freqFilter]);
 const hasFilters = Boolean(searchQuery.trim()) || statusFilter !== 'all' || freqFilter !== 'all';
 const [loading, setLoading] = useState(true);
 const [createOpen, setCreateOpen] = useState(false);
 const [editOpen, setEditOpen] = useState(false);
 const [deleteOpen, setDeleteOpen] = useState(false);
 const [selectedSupplier, setSelectedSupplier] = useState<Supplier | null>(null);

 const [formName, setFormName] = useState('');
 const [formContact, setFormContact] = useState('');
 const [formPhone, setFormPhone] = useState('');
 const [formEmail, setFormEmail] = useState('');
 const [formAddress, setFormAddress] = useState('');
 // Frecuencia
 const [formFreqType, setFormFreqType] = useState('none');
 const [formFreqDays, setFormFreqDays] = useState('');
 const [formFreqDates, setFormFreqDates] = useState('');
 const [formFreqNote, setFormFreqNote] = useState('');
 const [formFreqAnchor, setFormFreqAnchor] = useState('');
 const [formError, setFormError] = useState('');
 const [formLoading, setFormLoading] = useState(false);

 const fetchSuppliers = () => {
 setLoading(true);
 fetch('/api/suppliers')
 .then((res) => res.json())
 .then((data) => {
 if (Array.isArray(data)) setSuppliers(data);
 setLoading(false);
 })
 .catch(() => setLoading(false));
 };

 useEffect(() => {
 fetchSuppliers();
 }, []);

 const resetForm = () => {
 setFormName('');
 setFormContact('');
 setFormPhone('');
 setFormEmail('');
 setFormAddress('');
 setFormFreqType('none');
 setFormFreqDays('');
 setFormFreqDates('');
 setFormFreqNote('');
 setFormFreqAnchor('');
 setFormError('');
 };

 const freqPayload = () => {
 const type = formFreqType;
 return {
 frequencyType: type,
 frequencyDays: type === 'days' && formFreqDays ? Math.max(1, parseInt(formFreqDays, 10) || 0) : null,
 frequencyDates: type === 'dates' ? formFreqDates.trim() : null,
 frequencyNote: formFreqNote.trim() || null,
 frequencyAnchorDate: type === 'days' ? (formFreqAnchor || null) : null,
 };
 };

 const handleCreate = async (e: React.FormEvent) => {
 e.preventDefault();
 setFormError('');
 setFormLoading(true);

 const res = await fetch('/api/suppliers', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({
 name: formName,
 contact: formContact,
 phone: formPhone,
 email: formEmail,
 address: formAddress,
 active: true,
 ...freqPayload(),
 }),
 });

 const data = await res.json();
 setFormLoading(false);

 if (!res.ok) {
 setFormError(data.error || 'Error creating supplier');
 return;
 }

 setCreateOpen(false);
 resetForm();
 fetchSuppliers();
 };

 const handleEdit = async (e: React.FormEvent) => {
 e.preventDefault();
 if (!selectedSupplier) return;
 setFormError('');
 setFormLoading(true);

 const res = await fetch(`/api/suppliers/${selectedSupplier.id}`, {
 method: 'PUT',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({
 name: formName,
 contact: formContact,
 phone: formPhone,
 email: formEmail,
 address: formAddress,
 ...freqPayload(),
 }),
 });

 const data = await res.json();
 setFormLoading(false);

 if (!res.ok) {
 setFormError(data.error || 'Error updating supplier');
 return;
 }

 setEditOpen(false);
 resetForm();
 setSelectedSupplier(null);
 fetchSuppliers();
 };

 const handleDelete = async () => {
 if (!selectedSupplier) return;
 const res = await fetch(`/api/suppliers/${selectedSupplier.id}`, { method: 'DELETE' });
 const data = await res.json().catch(() => ({}));
 if (res.ok) {
 setDeleteOpen(false);
 setSelectedSupplier(null);
 fetchSuppliers();
 toast.success('Proveedor eliminado');
 } else {
 toast.error(data.error || 'No se pudo eliminar el proveedor');
 }
 };

 const openEdit = (supplier: Supplier) => {
 setSelectedSupplier(supplier);
 setFormName(supplier.name);
 setFormContact(supplier.contact);
 setFormPhone(supplier.phone);
 setFormEmail(supplier.email);
 setFormAddress('');
 setFormFreqType(supplier.frequencyType || 'none');
 setFormFreqDays(supplier.frequencyDays ? String(supplier.frequencyDays) : '');
 setFormFreqDates(supplier.frequencyDates || '');
 setFormFreqNote(supplier.frequencyNote || '');
 setFormFreqAnchor(supplier.frequencyAnchorDate ? supplier.frequencyAnchorDate.slice(0, 10) : '');
 setEditOpen(true);
 };

 const openDelete = (supplier: Supplier) => {
 setSelectedSupplier(supplier);
 setDeleteOpen(true);
 };

 // Campos del formulario de frecuencia (compartido por crear/editar)
 const freqFields = (
 <div className="space-y-3 rounded-lg border border-line bg-canvas p-3">
 <div className="flex items-center gap-2 text-sm font-medium text-fg">
 <CalendarDays className="h-4 w-4 text-primary" />
 Frecuencia de visita/pedido (aparece en el calendario)
 </div>
 <div className="space-y-2">
 <Label>Tipo</Label>
 <Select value={formFreqType} onValueChange={(v) => {
   setFormFreqType(v);
   if (v === 'days' && !formFreqAnchor) setFormFreqAnchor(todayKey());
 }}>
 <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
 <SelectContent>
 <SelectItem value="none">Sin frecuencia</SelectItem>
 <SelectItem value="days">Cada X días</SelectItem>
 <SelectItem value="dates">Fechas específicas del mes</SelectItem>
 <SelectItem value="unsure">No definitivo (aún sin fecha)</SelectItem>
 </SelectContent>
 </Select>
 </div>
 {formFreqType === 'days' && (
 <div className="space-y-3">
 <div className="space-y-2">
 <Label htmlFor="freq-days">Cada cuántos días</Label>
 <Input
 id="freq-days"
 type="number"
 min={1}
 max={365}
 inputMode="numeric"
 value={formFreqDays}
 onChange={(e) => setFormFreqDays(e.target.value)}
 placeholder="Ej. 15"
 />
 </div>
 <div className="space-y-2">
 <Label htmlFor="freq-anchor">Primera visita (día en que empieza)</Label>
 <Input
 id="freq-anchor"
 type="date"
 value={formFreqAnchor}
 onChange={(e) => setFormFreqAnchor(e.target.value)}
 />
 <p className="text-xs text-fg-muted">
 Desde este día se cuentan los intervalos. Antes de esa fecha no aparece en el calendario.
 </p>
 </div>
 {formFreqAnchor && formFreqDays && (
 <div className="space-y-1">
 <Label>Próximas visitas</Label>
 <div className="flex flex-wrap gap-1.5">
 {baseOccurrences(
 { id: 0, name: '', frequencyType: 'days', frequencyDays: parseInt(formFreqDays, 10) || 0, frequencyDates: null, frequencyNote: null, frequencyAnchorDate: formFreqAnchor },
 formFreqAnchor,
 addDaysKey(formFreqAnchor, 400),
 )
 .slice(0, 5)
 .map((v) => (
 <span key={v.date} className="rounded-md border border-line bg-surface-2 px-2 py-1 text-xs text-fg">
 {v.date.split('-').reverse().join('/')}
 </span>
 ))}
 </div>
 </div>
 )}
 </div>
 )}
 {formFreqType === 'dates' && (
 <div className="space-y-2">
 <Label htmlFor="freq-dates">Días del mes (separados por coma)</Label>
 <Input
 id="freq-dates"
 value={formFreqDates}
 onChange={(e) => setFormFreqDates(e.target.value)}
 placeholder="Ej. 1,15"
 />
 </div>
 )}
 {formFreqType !== 'none' && (
 <div className="space-y-2">
 <Label htmlFor="freq-note">Nota (opcional)</Label>
 <Input
 id="freq-note"
 value={formFreqNote}
 onChange={(e) => setFormFreqNote(e.target.value)}
 placeholder={formFreqType === 'unsure' ? 'Ej. pasa los martes, por confirmar' : 'Ej. pedido de refrescos'}
 />
 </div>
 )}
 </div>
 );

 return (
 <div className="space-y-4">
 <div className="flex flex-wrap items-center justify-between gap-2">
 <p className="text-small text-fg-muted">Administra tus proveedores, su teléfono de WhatsApp y sus días de visita.</p>
 <Dialog open={createOpen} onOpenChange={(o) => { setCreateOpen(o); if (!o) resetForm(); }}>
 <DialogTrigger asChild>
 <Button>
 <Plus className="mr-2 h-4 w-4" />
 Crear proveedor
 </Button>
 </DialogTrigger>
 <DialogContent className="max-h-[85vh] overflow-y-auto">
 <DialogHeader>
 <DialogTitle>Crear proveedor</DialogTitle>
 <DialogDescription>Agrega un nuevo proveedor</DialogDescription>
 </DialogHeader>
 <form onSubmit={handleCreate}>
 <div className="space-y-4 py-4">
 {formError && (
 <div className="rounded-lg border border-danger-500/25 bg-danger-500/10 px-4 py-3 text-sm text-danger-700">
 {formError}
 </div>
 )}
 <div className="space-y-2">
 <Label>Nombre</Label>
 <Input value={formName} onChange={(e) => setFormName(e.target.value)} required />
 </div>
 <div className="space-y-2">
 <Label>Persona de contacto</Label>
 <Input value={formContact} onChange={(e) => setFormContact(e.target.value)} />
 </div>
 <div className="grid grid-cols-2 gap-4">
 <div className="space-y-2">
 <Label>Teléfono</Label>
 <Input value={formPhone} onChange={(e) => setFormPhone(e.target.value)} />
 </div>
 <div className="space-y-2">
 <Label>Correo</Label>
 <Input type="email" value={formEmail} onChange={(e) => setFormEmail(e.target.value)} />
 </div>
 </div>
 {freqFields}
 </div>
 <DialogFooter>
 <Button type="submit" disabled={formLoading}>
 {formLoading ? 'Creando...' : 'Crear'}
 </Button>
 </DialogFooter>
 </form>
 </DialogContent>
 </Dialog>
 </div>

 {/* FEAT-02: filtros combinables */}
 <div className="flex flex-wrap items-center gap-2">
 <div className="relative min-w-[200px] flex-1">
 <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
 <Input value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Buscar proveedor por nombre, contacto, teléfono o correo..." className="h-9 pl-9" aria-label="Buscar proveedores" />
 </div>
 <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as 'all' | 'active' | 'inactive')}>
 <SelectTrigger className="h-9 w-[150px]" aria-label="Filtrar por estado"><SelectValue placeholder="Estado" /></SelectTrigger>
 <SelectContent>
 <SelectItem value="all">Todos los estados</SelectItem>
 <SelectItem value="active">Solo activos</SelectItem>
 <SelectItem value="inactive">Solo inactivos</SelectItem>
 </SelectContent>
 </Select>
 <Select value={freqFilter} onValueChange={setFreqFilter}>
 <SelectTrigger className="h-9 w-[170px]" aria-label="Filtrar por frecuencia"><SelectValue placeholder="Frecuencia" /></SelectTrigger>
 <SelectContent>
 <SelectItem value="all">Toda frecuencia</SelectItem>
 <SelectItem value="none">Sin frecuencia</SelectItem>
 <SelectItem value="days">Cada X días</SelectItem>
 <SelectItem value="dates">Fechas del mes</SelectItem>
 <SelectItem value="unsure">No definitivo</SelectItem>
 </SelectContent>
 </Select>
 {hasFilters && (
 <Button variant="ghost" size="sm" className="h-9 text-xs" onClick={() => { setSearchQuery(''); setStatusFilter('all'); setFreqFilter('all'); }}>
 <X className="mr-1 h-3.5 w-3.5" /> Limpiar
 </Button>
 )}
 <span className="text-caption text-fg-subtle">{filteredSuppliers.length} de {suppliers.length}</span>
 </div>

 <Card className="border-line bg-surface-2">
 <CardContent className="p-0">
 <div className="overflow-x-auto -mx-1 px-1">
 <Table containerClassName="max-h-[33vh] overflow-y-auto">
 <TableHeader>
 <TableRow>
 <TableHead>Nombre</TableHead>
 <TableHead>Contacto</TableHead>
 <TableHead>Teléfono</TableHead>
 <TableHead>Correo</TableHead>
 <TableHead>Frecuencia</TableHead>
 <TableHead>Estado</TableHead>
 <TableHead className="text-right">Acciones</TableHead>
 </TableRow>
 </TableHeader>
 <TableBody>
 {loading ? (
 Array.from({ length: 5 }).map((_, i) => (
 <TableRow key={i}>
 {Array.from({ length: 7 }).map((_, j) => (
 <TableCell key={j}>
 <Skeleton className="h-4 w-full bg-line" />
 </TableCell>
 ))}
 </TableRow>
 ))
 ) : filteredSuppliers.length === 0 ? (
 <TableRow>
 <TableCell colSpan={7} className="text-center text-fg-muted py-8">
 {hasFilters ? 'Ningún proveedor coincide con los filtros' : 'No hay proveedores aún'}
 </TableCell>
 </TableRow>
 ) : (
 filteredSuppliers.map((supplier) => (
 <TableRow key={supplier.id}>
 <TableCell className="font-medium text-fg">{supplier.name}</TableCell>
 <TableCell className="text-fg-muted">{supplier.contact || '—'}</TableCell>
 <TableCell className="text-fg-muted">{supplier.phone || '—'}</TableCell>
 <TableCell className="text-fg-muted">{supplier.email || '—'}</TableCell>
 <TableCell>
 {supplier.frequencyType && supplier.frequencyType !== 'none' ? (
 <Badge variant="outline" className="text-xs">{freqText(supplier)}</Badge>
 ) : (
 <span className="text-xs text-fg-subtle">—</span>
 )}
 </TableCell>
 <TableCell>
 <Badge variant={supplier.active ? 'default' : 'secondary'}>
 {supplier.active ? 'Activo' : 'Inactivo'}
 </Badge>
 </TableCell>
 <TableCell className="text-right">
 <div className="flex justify-end gap-1">
 <Button variant="ghost" size="icon" aria-label={`Editar proveedor ${supplier.name}`} onClick={() => openEdit(supplier)}>
 <Pencil className="h-4 w-4 text-fg-muted" />
 </Button>
 <Button variant="ghost" size="icon" aria-label={`Eliminar proveedor ${supplier.name}`} onClick={() => openDelete(supplier)}>
 <Trash2 className="h-4 w-4 text-danger-700" />
 </Button>
 </div>
 </TableCell>
 </TableRow>
 ))
 )}
 </TableBody>
 </Table>
 </div>
 </CardContent>
 </Card>

 {/* Edit Dialog */}
 <Dialog open={editOpen} onOpenChange={(o) => { setEditOpen(o); if (!o) { resetForm(); setSelectedSupplier(null); } }}>
 <DialogContent className="max-h-[85vh] overflow-y-auto">
 <DialogHeader>
 <DialogTitle>Editar proveedor</DialogTitle>
 <DialogDescription>Actualiza la información del proveedor</DialogDescription>
 </DialogHeader>
 <form onSubmit={handleEdit}>
 <div className="space-y-4 py-4">
 {formError && (
 <div className="rounded-lg border border-danger-500/25 bg-danger-500/10 px-4 py-3 text-sm text-danger-700">
 {formError}
 </div>
 )}
 <div className="space-y-2">
 <Label>Nombre</Label>
 <Input value={formName} onChange={(e) => setFormName(e.target.value)} required />
 </div>
 <div className="space-y-2">
 <Label>Persona de contacto</Label>
 <Input value={formContact} onChange={(e) => setFormContact(e.target.value)} />
 </div>
 <div className="grid grid-cols-2 gap-4">
 <div className="space-y-2">
 <Label>Teléfono</Label>
 <Input value={formPhone} onChange={(e) => setFormPhone(e.target.value)} />
 </div>
 <div className="space-y-2">
 <Label>Correo</Label>
 <Input type="email" value={formEmail} onChange={(e) => setFormEmail(e.target.value)} />
 </div>
 </div>
 {freqFields}
 </div>
 <DialogFooter>
 <Button type="submit" disabled={formLoading}>
 {formLoading ? 'Guardando...' : 'Guardar cambios'}
 </Button>
 </DialogFooter>
 </form>
 </DialogContent>
 </Dialog>

 {/* Delete Confirmation */}
 <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
 <DialogContent>
 <DialogHeader>
 <DialogTitle>Eliminar proveedor</DialogTitle>
 <DialogDescription>
 ¿Seguro que quieres eliminar a {selectedSupplier?.name}? Esta acción no se puede deshacer.
 </DialogDescription>
 </DialogHeader>
 <DialogFooter>
 <DialogClose asChild>
 <Button variant="secondary">Cancelar</Button>
 </DialogClose>
 <Button variant="destructive" onClick={handleDelete}>
 Eliminar
 </Button>
 </DialogFooter>
 </DialogContent>
 </Dialog>
 </div>
 );
}
