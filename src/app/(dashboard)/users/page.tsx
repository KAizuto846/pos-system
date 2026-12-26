'use client';

import { useState, useEffect, useMemo } from 'react';
import { Plus, Pencil, Trash2, Power, PowerOff, Search } from 'lucide-react';
import toast from 'react-hot-toast';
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
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';

interface User {
  id: number;
  username: string;
  name: string;
  role: string;
  active: boolean;
  recoveryEmail: string | null;
 whatsappPhone: string | null;
  createdAt: string;
}

export default function UsersPage() {
  const [users, setUsers] = useState<User[]>([]);
 // FEAT-02: filtros combinables (busqueda + rol + estado).
 const [userSearch, setUserSearch] = useState('');
 const [roleFilter, setRoleFilter] = useState('all');
 const [statusFilter, setStatusFilter] = useState('all');
 const visibleUsers = useMemo(() => {
 const q = userSearch.trim().toLowerCase();
 return users.filter((u) => {
 if (roleFilter !== 'all' && u.role !== roleFilter) return false;
 if (statusFilter === 'active' && !u.active) return false;
 if (statusFilter === 'inactive' && u.active) return false;
 if (!q) return true;
 return [u.name, u.username, u.recoveryEmail || '', u.whatsappPhone || ''].some((v) => v.toLowerCase().includes(q));
 });
 }, [users, userSearch, roleFilter, statusFilter]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);

  // Form state
  const [formName, setFormName] = useState('');
  const [formUsername, setFormUsername] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formRecoveryEmail, setFormRecoveryEmail] = useState('');
 const [formPhone, setFormPhone] = useState('');
  const [formRole, setFormRole] = useState('CASHIER');
  const [formError, setFormError] = useState('');
  const [formLoading, setFormLoading] = useState(false);

  const fetchUsers = () => {
    setLoading(true);
    fetch('/api/users')
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data)) setUsers(data);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const resetForm = () => {
    setFormName('');
    setFormUsername('');
    setFormPassword('');
    setFormRecoveryEmail('');
 setFormPhone('');
    setFormRole('CASHIER');
    setFormError('');
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setFormLoading(true);

    const res = await fetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: formName,
        username: formUsername,
        password: formPassword,
        recoveryEmail: formRecoveryEmail || '',
 phone: formPhone || '',
        role: formRole,
        active: true,
      }),
    });

    const data = await res.json();
    setFormLoading(false);

    if (!res.ok) {
      setFormError(data.error || 'Error creating user');
      return;
    }

    setCreateOpen(false);
    resetForm();
    fetchUsers();
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser) return;
    setFormError('');
    setFormLoading(true);

    const body: Record<string, unknown> = {
      name: formName,
      username: formUsername,
      recoveryEmail: formRecoveryEmail || '',
 phone: formPhone || '',
      role: formRole,
    };
    if (formPassword) body.password = formPassword;

    const res = await fetch(`/api/users/${selectedUser.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const data = await res.json();
    setFormLoading(false);

    if (!res.ok) {
      setFormError(data.error || 'Error updating user');
      return;
    }

    setEditOpen(false);
    resetForm();
    setSelectedUser(null);
    fetchUsers();
  };

  const handleDelete = async () => {
    if (!selectedUser) return;

    const res = await fetch(`/api/users/${selectedUser.id}`, {
      method: 'DELETE',
    });
    const data = await res.json().catch(() => ({}));

    if (res.ok) {
      setDeleteOpen(false);
      setSelectedUser(null);
      fetchUsers();
      if (data.softDelete) {
        toast.success('Usuario desactivado: tiene historial (ventas, caja o reembolsos). Se mantiene por integridad de datos.');
      } else {
        toast.success('Usuario eliminado correctamente');
      }
    } else {
      toast.error(data.error || 'Error al eliminar usuario');
    }
  };

  const toggleActive = async (user: User) => {
    const res = await fetch(`/api/users/${user.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: !user.active }),
    });

    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      fetchUsers();
    } else {
      toast.error(data.error || 'No se pudo cambiar el estado del usuario');
    }
  };

  const openEdit = (user: User) => {
    setSelectedUser(user);
    setFormName(user.name);
    setFormUsername(user.username);
    setFormPassword('');
    setFormRecoveryEmail(user.recoveryEmail || '');
 setFormPhone(user.whatsappPhone || '');
    setFormRole(user.role);
    setEditOpen(true);
  };

  const openDelete = (user: User) => {
    setSelectedUser(user);
    setDeleteOpen(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-h1 font-semibold tracking-tight text-fg">Usuarios</h2>
          <p className="text-sm text-fg-muted mt-1">Manage system users</p>
        </div>
        <Dialog open={createOpen} onOpenChange={(o) => { setCreateOpen(o); if (!o) resetForm(); }}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="mr-2 h-4 w-4" />
              Crear usuario
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Crear usuario</DialogTitle>
              <DialogDescription>Add a new user to the system</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreate}>
              <div className="space-y-4 py-4">
                {formError && (
                  <div className="rounded-lg border border-danger-500/25 bg-danger-500/10 px-4 py-3 text-sm text-danger-700">
                    {formError}
                  </div>
                )}
                <div className="space-y-2">
                  <Label htmlFor="create-name">Full Name</Label>
                  <Input id="create-name" value={formName} onChange={(e) => setFormName(e.target.value)} required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="create-username">Username</Label>
                  <Input id="create-username" value={formUsername} onChange={(e) => setFormUsername(e.target.value)} required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="create-password">Password</Label>
                  <Input id="create-password" type="password" value={formPassword} onChange={(e) => setFormPassword(e.target.value)} required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="create-recoveryEmail">Correo de recuperación (opcional)</Label>
                  <Input id="create-recoveryEmail" type="email" placeholder="tu@correo.com" value={formRecoveryEmail} onChange={(e) => setFormRecoveryEmail(e.target.value)} />
                  <p className="text-caption text-fg-subtle">Para recuperar en /forgot-password</p>
                </div>
 <div className="space-y-2">
 <Label htmlFor="create-phone">Teléfono de WhatsApp (opcional)</Label>
 <Input id="create-phone" type="tel" inputMode="tel" placeholder="5215512345678" value={formPhone} onChange={(e) => setFormPhone(e.target.value)} />
 <p className="text-caption text-fg-subtle">Se vincula automáticamente en Administración → WhatsApp</p>
 </div>
                <div className="space-y-2">
                  <Label>Role</Label>
                  <Select value={formRole} onValueChange={setFormRole}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="CASHIER">Cajero</SelectItem>
                      <SelectItem value="HELPER">Ayudante (sin inventario ni pedidos)</SelectItem>
                      <SelectItem value="ADMIN">Admin</SelectItem>
                    </SelectContent>
                  </Select>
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

      <div className="flex flex-wrap items-center gap-2">
 <div className="relative min-w-[200px] flex-1">
 <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
 <Input value={userSearch} onChange={(e) => setUserSearch(e.target.value)} placeholder="Buscar usuario..." className="h-9 pl-9" aria-label="Buscar usuarios" />
 </div>
 <Select value={roleFilter} onValueChange={setRoleFilter}>
 <SelectTrigger className="h-9 w-[150px]" aria-label="Filtrar por rol"><SelectValue placeholder="Rol" /></SelectTrigger>
 <SelectContent>
 <SelectItem value="all">Todos los roles</SelectItem>
 <SelectItem value="ADMIN">Administrador</SelectItem>
 <SelectItem value="CASHIER">Cajero</SelectItem>
 <SelectItem value="HELPER">Ayudante</SelectItem>
 </SelectContent>
 </Select>
 <Select value={statusFilter} onValueChange={setStatusFilter}>
 <SelectTrigger className="h-9 w-[150px]" aria-label="Filtrar por estado"><SelectValue placeholder="Estado" /></SelectTrigger>
 <SelectContent>
 <SelectItem value="all">Todos los estados</SelectItem>
 <SelectItem value="active">Solo activos</SelectItem>
 <SelectItem value="inactive">Solo inactivos</SelectItem>
 </SelectContent>
 </Select>
 <span className="text-caption text-fg-subtle">{visibleUsers.length} de {users.length}</span>
</div>
<Card className="border-line bg-surface-2">
        <CardContent className="p-0">
          <div className="overflow-x-auto -mx-1 px-1">
           <Table containerClassName="max-h-[33vh] overflow-y-auto">
                       <TableHeader>
                         <TableRow>
                           <TableHead>Name</TableHead>
                           <TableHead>Username</TableHead>
                           <TableHead>Recuperación</TableHead>
 <TableHead>Teléfono</TableHead>
                           <TableHead>Role</TableHead>
                           <TableHead>Status</TableHead>
                           <TableHead className="text-right">Actions</TableHead>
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
                         ) : visibleUsers.length === 0 ? (
                           <TableRow>
                             <TableCell colSpan={7} className="text-center text-fg-muted py-8">
                               No users found
                             </TableCell>
                           </TableRow>
                         ) : (
                           visibleUsers.map((user) => (
                             <TableRow key={user.id}>
                               <TableCell className="font-medium text-fg">{user.name}</TableCell>
                               <TableCell className="text-fg-muted">{user.username}</TableCell>
 <TableCell className="text-fg-muted">{user.recoveryEmail || '—'}</TableCell>
 <TableCell className="font-mono text-xs text-fg-muted">{user.whatsappPhone || '—'}</TableCell>
                               <TableCell>
                                 <Badge variant={user.role === 'ADMIN' ? 'default' : 'secondary'}>
                                   {user.role === 'ADMIN' ? 'Admin' : user.role === 'HELPER' ? 'Ayudante' : 'Cajero'}
                                 </Badge>
                               </TableCell>
                               <TableCell>
                                 <Badge variant={user.active ? 'default' : 'secondary'}>
                                   {user.active ? 'Activo' : 'Inactivo'}
                                 </Badge>
                               </TableCell>
                               <TableCell className="text-right">
                                 <div className="flex justify-end gap-1">
                                   <Button variant="ghost" size="icon" onClick={() => toggleActive(user)} title="Activar o desactivar usuario" aria-label={user.active ? `Desactivar usuario ${user.name}` : `Activar usuario ${user.name}`}>
                                     {user.active ? <PowerOff className="h-4 w-4 text-danger-700" /> : <Power className="h-4 w-4 text-brand" />}
                                   </Button>
                                   <Button variant="ghost" size="icon" aria-label={`Editar usuario ${user.name}`} onClick={() => openEdit(user)}>
                                     <Pencil className="h-4 w-4 text-fg-muted" />
                                   </Button>
                                   <Button variant="ghost" size="icon" aria-label={`Eliminar usuario ${user.name}`} onClick={() => openDelete(user)}>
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
      <Dialog open={editOpen} onOpenChange={(o) => { setEditOpen(o); if (!o) resetForm(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Editar usuario</DialogTitle>
            <DialogDescription>Update user information</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleEdit}>
            <div className="space-y-4 py-4">
              {formError && (
                <div className="rounded-lg border border-danger-500/25 bg-danger-500/10 px-4 py-3 text-sm text-danger-700">
                  {formError}
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="edit-name">Full Name</Label>
                <Input id="edit-name" value={formName} onChange={(e) => setFormName(e.target.value)} required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-username">Username</Label>
                <Input id="edit-username" value={formUsername} onChange={(e) => setFormUsername(e.target.value)} required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-password">Password (leave blank to keep current)</Label>
                <Input id="edit-password" type="password" value={formPassword} onChange={(e) => setFormPassword(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-recoveryEmail">Correo de recuperación (opcional)</Label>
                <Input id="edit-recoveryEmail" type="email" placeholder="tu@correo.com" value={formRecoveryEmail} onChange={(e) => setFormRecoveryEmail(e.target.value)} />
              </div>
 <div className="space-y-2">
 <Label htmlFor="edit-phone">Teléfono de WhatsApp (opcional)</Label>
 <Input id="edit-phone" type="tel" inputMode="tel" placeholder="5215512345678" value={formPhone} onChange={(e) => setFormPhone(e.target.value)} />
 </div>
              <div className="space-y-2">
                <Label>Role</Label>
                <Select value={formRole} onValueChange={setFormRole}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CASHIER">Cajero</SelectItem>
                    <SelectItem value="HELPER">Ayudante (sin inventario ni pedidos)</SelectItem>
                    <SelectItem value="ADMIN">Admin</SelectItem>
                  </SelectContent>
                </Select>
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
            <DialogTitle>Eliminar usuario</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete {selectedUser?.name}? This action cannot be undone.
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
