'use client';

import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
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

export default function DepartmentsPage() {
  const [departments, setDepartments] = useState<Department[]>([]);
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
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-h1 font-semibold tracking-tight text-fg">Departamentos</h2>
          <p className="text-sm text-fg-muted mt-1">Manage product departments</p>
        </div>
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
              <DialogDescription>Add a new department</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreate}>
              <div className="space-y-4 py-4">
                {formError && (
                  <div className="rounded-lg border border-danger-500/25 bg-danger-500/10 px-4 py-3 text-sm text-danger-400">
                    {formError}
                  </div>
                )}
                <div className="space-y-2">
                  <Label>Name</Label>
                  <Input value={formName} onChange={(e) => setFormName(e.target.value)} required />
                </div>
                <div className="space-y-2">
                  <Label>Description</Label>
                  <Input value={formDescription} onChange={(e) => setFormDescription(e.target.value)} />
                </div>
              </div>
              <DialogFooter>
                <Button type="submit" disabled={formLoading}>
                  {formLoading ? 'Creating...' : 'Create'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <Card className="border-line bg-surface-2">
        <CardContent className="p-0">
          <div className="overflow-x-auto -mx-1 px-1">
           <Table>
                       <TableHeader>
                         <TableRow>
                           <TableHead>Name</TableHead>
                           <TableHead>Description</TableHead>
                           <TableHead>Status</TableHead>
                           <TableHead className="text-right">Actions</TableHead>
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
                         ) : departments.length === 0 ? (
                           <TableRow>
                             <TableCell colSpan={4} className="text-center text-fg-muted py-8">
                               No departments found
                             </TableCell>
                           </TableRow>
                         ) : (
                           departments.map((dept) => (
                             <TableRow key={dept.id}>
                               <TableCell className="font-medium text-fg">{dept.name}</TableCell>
                               <TableCell className="text-fg-muted">{dept.description || '—'}</TableCell>
                               <TableCell>
                                 <Badge variant={dept.active ? 'default' : 'secondary'}>
                                   {dept.active ? 'Active' : 'Inactive'}
                                 </Badge>
                               </TableCell>
                               <TableCell className="text-right">
                                 <div className="flex justify-end gap-1">
                                   <Button variant="ghost" size="icon" aria-label={`Editar departamento ${dept.name}`} onClick={() => openEdit(dept)}>
                                     <Pencil className="h-4 w-4 text-fg-muted" />
                                   </Button>
                                   <Button variant="ghost" size="icon" aria-label={`Eliminar departamento ${dept.name}`} onClick={() => openDelete(dept)}>
                                     <Trash2 className="h-4 w-4 text-danger-400" />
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
            <DialogDescription>Update department information</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleEdit}>
            <div className="space-y-4 py-4">
              {formError && (
                <div className="rounded-lg border border-danger-500/25 bg-danger-500/10 px-4 py-3 text-sm text-danger-400">
                  {formError}
                </div>
              )}
              <div className="space-y-2">
                <Label>Name</Label>
                <Input value={formName} onChange={(e) => setFormName(e.target.value)} required />
              </div>
              <div className="space-y-2">
                <Label>Description</Label>
                <Input value={formDescription} onChange={(e) => setFormDescription(e.target.value)} />
              </div>
            </div>
            <DialogFooter>
              <Button type="submit" disabled={formLoading}>
                {formLoading ? 'Saving...' : 'Save Changes'}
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
              Are you sure you want to delete {selectedDepartment?.name}? This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="secondary">Cancelar</Button>
            </DialogClose>
            <Button variant="destructive" onClick={handleDelete}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
