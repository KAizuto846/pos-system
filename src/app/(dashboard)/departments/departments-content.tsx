'use client';

import { useState, useEffect, useMemo } from 'react';
import toast from 'react-hot-toast';
import { Plus, Pencil, Trash2, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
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

interface Department {
  id: number;
  name: string;
  description: string;
  active: boolean;
}

export default function DepartmentsContent() {
  const [departments, setDepartments] = useState<Department[]>([]);
 // FEAT-02: filtros combinables (busqueda + estado).
 const [searchQuery, setSearchQuery] = useState('');
 const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
 const filteredDepartments = useMemo(() => {
 const q = searchQuery.trim().toLowerCase();
 return departments.filter((d) => {
 if (statusFilter === 'active' && !d.active) return false;
 if (statusFilter === 'inactive' && d.active) return false;
 if (!q) return true;
 return [d.name, d.description].some((v) => (v || '').toLowerCase().includes(q));
 });
 }, [departments, searchQuery, statusFilter]);
 const hasFilters = Boolean(searchQuery.trim()) || statusFilter !== 'all';
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [selectedDepartment, setSelectedDepartment] = useState<Department | null>(null);

  const [formName, setFormName] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formError, setFormError] = useState('');
  const [formLoading, setFormLoading] = useState(false);

  const fetchDepartments = () => {
    setLoading(true);
    fetch('/api/departments')
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data)) setDepartments(data);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  };

  useEffect(() => {
    fetchDepartments();
  }, []);

  const resetForm = () => {
    setFormName('');
    setFormDescription('');
    setFormError('');
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setFormLoading(true);

    const res = await fetch('/api/departments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: formName, description: formDescription, active: true }),
    });

    const data = await res.json();
    setFormLoading(false);

    if (!res.ok) {
      setFormError(data.error || 'Error creating department');
      return;
    }

    setCreateOpen(false);
    resetForm();
    fetchDepartments();
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDepartment) return;
    setFormError('');
    setFormLoading(true);

    const res = await fetch(`/api/departments/${selectedDepartment.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: formName, description: formDescription }),
    });

    const data = await res.json();
    setFormLoading(false);

    if (!res.ok) {
      setFormError(data.error || 'Error updating department');
      return;
    }

    setEditOpen(false);
    resetForm();
    setSelectedDepartment(null);
    fetchDepartments();
  };

  const handleDelete = async () => {
    if (!selectedDepartment) return;
    const res = await fetch(`/api/departments/${selectedDepartment.id}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setDeleteOpen(false);
      setSelectedDepartment(null);
      fetchDepartments();
      toast.success('Departamento eliminado');
    } else {
      toast.error(data.error || 'No se pudo eliminar el departamento');
    }
  };

  const openEdit = (dept: Department) => {
    setSelectedDepartment(dept);
    setFormName(dept.name);
    setFormDescription(dept.description);
    setEditOpen(true);
  };

  const openDelete = (dept: Department) => {
    setSelectedDepartment(dept);
    setDeleteOpen(true);
  };

  return (
    <div className="space-y-6">
 <div className="flex flex-wrap items-center justify-between gap-2">
 <p className="text-small text-fg-muted">Organiza el catálogo por departamentos para filtrar productos y reportes.</p>
        <Dialog open={createOpen} onOpenChange={(o) => { setCreateOpen(o); if (!o) resetForm(); }}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="mr-2 h-4 w-4" />
              Crear departamento
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Crear departamento</DialogTitle>
              <DialogDescription>Agrega un nuevo departamento al catálogo</DialogDescription>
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
                  <Label>Descripción</Label>
                  <Input value={formDescription} onChange={(e) => setFormDescription(e.target.value)} />
                </div>
              </div>
              <DialogFooter>
                <Button type="submit" disabled={formLoading}>
                  {formLoading ? 'Creando…' : 'Crear'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <div className="flex flex-wrap items-center gap-2">
 <div className="relative min-w-[200px] flex-1">
 <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
 <Input value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Buscar departamento por nombre o descripción..." className="h-9 pl-9" aria-label="Buscar departamentos" />
 </div>
 <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as 'all' | 'active' | 'inactive')}>
 <SelectTrigger className="h-9 w-[150px]" aria-label="Filtrar por estado"><SelectValue placeholder="Estado" /></SelectTrigger>
 <SelectContent>
 <SelectItem value="all">Todos los estados</SelectItem>
 <SelectItem value="active">Solo activos</SelectItem>
 <SelectItem value="inactive">Solo inactivos</SelectItem>
 </SelectContent>
 </Select>
 {hasFilters && (
 <Button variant="ghost" size="sm" className="h-9 text-xs" onClick={() => { setSearchQuery(''); setStatusFilter('all'); }}>
 <X className="mr-1 h-3.5 w-3.5" /> Limpiar
 </Button>
 )}
 <span className="text-caption text-fg-subtle">{filteredDepartments.length} de {departments.length}</span>
 </div>

 <Card className="border-line bg-surface-2">
        <CardContent className="p-0">
          <div className="overflow-x-auto -mx-1 px-1">
           <Table containerClassName="max-h-[33vh] overflow-y-auto">
                       <TableHeader>
                         <TableRow>
                           <TableHead>Nombre</TableHead>
                           <TableHead>Descripción</TableHead>
                           <TableHead>Estado</TableHead>
                           <TableHead className="text-right">Acciones</TableHead>
                         </TableRow>
                       </TableHeader>
                       <TableBody>
                         {loading ? (
                           Array.from({ length: 5 }).map((_, i) => (
                             <TableRow key={i}>
                               {Array.from({ length: 4 }).map((_, j) => (
                                 <TableCell key={j}>
                                   <Skeleton className="h-4 w-full bg-line" />
                                 </TableCell>
                               ))}
                             </TableRow>
                           ))
                         ) : filteredDepartments.length === 0 ? (
                           <TableRow>
                             <TableCell colSpan={4} className="text-center text-fg-muted py-8">
                               {hasFilters ? 'Ningún departamento coincide con los filtros' : 'Sin departamentos aún'}
                             </TableCell>
                           </TableRow>
                         ) : (
                           filteredDepartments.map((dept) => (
                             <TableRow key={dept.id}>
                               <TableCell className="font-medium text-fg">{dept.name}</TableCell>
                               <TableCell className="text-fg-muted">{dept.description || '—'}</TableCell>
                               <TableCell>
                                 <Badge variant={dept.active ? 'default' : 'secondary'}>
                                   {dept.active ? 'Activo' : 'Inactivo'}
                                 </Badge>
                               </TableCell>
                               <TableCell className="text-right">
                                 <div className="flex justify-end gap-1">
                                   <Button variant="ghost" size="icon" aria-label={`Editar departamento ${dept.name}`} onClick={() => openEdit(dept)}>
                                     <Pencil className="h-4 w-4 text-fg-muted" />
                                   </Button>
                                   <Button variant="ghost" size="icon" aria-label={`Eliminar departamento ${dept.name}`} onClick={() => openDelete(dept)}>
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
      <Dialog open={editOpen} onOpenChange={(o) => { setEditOpen(o); if (!o) { resetForm(); setSelectedDepartment(null); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Editar departamento</DialogTitle>
            <DialogDescription>Actualiza la información del departamento</DialogDescription>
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
                <Label>Descripción</Label>
                <Input value={formDescription} onChange={(e) => setFormDescription(e.target.value)} />
              </div>
            </div>
            <DialogFooter>
              <Button type="submit" disabled={formLoading}>
                {formLoading ? 'Guardando…' : 'Guardar cambios'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Eliminar departamento</DialogTitle>
            <DialogDescription>
              ¿Eliminar el departamento {selectedDepartment?.name}? Esta acción no se puede deshacer.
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
