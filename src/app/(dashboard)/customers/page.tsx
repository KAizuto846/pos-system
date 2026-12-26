'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import toast from 'react-hot-toast';
import { Search, Plus, Edit, Trash2, Fingerprint, User, Loader2, Star, TrendingUp, Clock, ClipboardList, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription, DialogClose } from '@/components/ui/dialog';
import { formatCurrency } from '@/lib/utils';

interface Customer {
  id: number;
  name: string;
  phone: string;
  email: string;
  fingerprintHash: string | null;
  totalSpent: number;
  purchaseCount: number;
  lastPurchaseAt: string | null;
  tier: string;
  active: boolean;
  createdAt: string;
}

const TIER_COLORS: Record<string, string> = {
  bronze: 'text-warn-700 border-warn-700 bg-warn-900/30',
  silver: 'text-fg-muted border-fg-subtle bg-line/30',
  gold: 'text-warn-y-700 border-warn-y-600 bg-warn-y-900/30',
};

const TIER_LABELS: Record<string, string> = {
  bronze: 'Bronce',
  silver: 'Plata',
  gold: 'Oro',
};

interface WishlistItem {
  id: number;
  customerId: number;
  productId: number | null;
  name: string;
  quantity: number | null;
  notes: string;
  product?: { id: number; name: string; barcode: string; price: number } | null;
}

interface ProductSearchResult {
  id: number;
  name: string;
  barcode: string;
  price: number;
  stock: number;
}

export default function CustomersPage() {
  const customersAbortRef = useRef<AbortController | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
 // FEAT-02: filtros combinables (nivel + orden) sobre la busqueda existente.
 const [tierFilter, setTierFilter] = useState('all');
 const [sortBy, setSortBy] = useState<'visits' | 'name' | 'spent'>('visits');
 const visibleCustomers = useMemo(() => {
 const list = customers.filter((c) => (tierFilter === 'all' ? true : c.tier === tierFilter));
 return [...list].sort((a, b) => {
 if (sortBy === 'name') return a.name.localeCompare(b.name);
 if (sortBy === 'spent') return b.totalSpent - a.totalSpent;
 return b.purchaseCount - a.purchaseCount;
 });
 }, [customers, tierFilter, sortBy]);
  const [showAddModal, setShowAddModal] = useState(false);
 useEffect(() => { const params = new URLSearchParams(window.location.search); if (params.get('nuevo') === '1') setShowAddModal(true); const q = params.get('q'); if (q) setSearch(q); }, []);

  const [showEditModal, setShowEditModal] = useState(false);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', email: '' });
 const [draftRestored, setDraftRestored] = useState(false);
  const [saving, setSaving] = useState(false);
 useEffect(() => {
 if (!showAddModal) return;
 try {
 const raw = window.localStorage.getItem('pos.customerDraft');
 if (!raw) return;
 const d = JSON.parse(raw) as { name?: string; phone?: string; email?: string };
 if (d.name || d.phone || d.email) {
 setForm({ name: d.name || '', phone: d.phone || '', email: d.email || '' });
 setDraftRestored(true);
 }
 } catch { /* borrador corrupto */ }
 }, [showAddModal]);
 useEffect(() => {
 if (!showAddModal) return;
 try { window.localStorage.setItem('pos.customerDraft', JSON.stringify(form)); } catch { /* sin almacenamiento */ }
 }, [form, showAddModal]);
  const [enrolling, setEnrolling] = useState(false);

  // ── Lista de medicamentos (wishlist del cliente) ──
  const [wishlistOpen, setWishlistOpen] = useState(false);
  const [wishlist, setWishlist] = useState<WishlistItem[]>([]);
  const [wishlistLoading, setWishlistLoading] = useState(false);
  const [wishSearch, setWishSearch] = useState('');
  const [wishResults, setWishResults] = useState<ProductSearchResult[]>([]);
  const [wishSearching, setWishSearching] = useState(false);
  const [wishName, setWishName] = useState('');
  const [wishQuantity, setWishQuantity] = useState('');
  const [wishNotes, setWishNotes] = useState('');
  const [wishAdding, setWishAdding] = useState(false);

  const loadWishlist = async (customerId: number) => {
    setWishlistLoading(true);
    try {
      const res = await fetch(`/api/customers/${customerId}/wishlist`);
      const data = await res.json();
      setWishlist(res.ok ? data.items || [] : []);
    } catch {
      setWishlist([]);
    } finally {
      setWishlistLoading(false);
    }
  };

  const openWishlist = (customer: Customer) => {
    setSelectedCustomer(customer);
    setWishlistOpen(true);
    setWishSearch('');
    setWishResults([]);
    setWishName('');
    setWishQuantity('');
    setWishNotes('');
    loadWishlist(customer.id);
  };

  const addWishlistItem = async (productId: number | null) => {
    if (!selectedCustomer) return;
    setWishAdding(true);
    try {
      const res = await fetch(`/api/customers/${selectedCustomer.id}/wishlist`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId,
          name: productId === null ? wishName.trim() : undefined,
          quantity: wishQuantity ? parseInt(wishQuantity) : undefined,
          notes: wishNotes.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Error al agregar');
        return;
      }
      toast.success('Agregado a la lista');
      setWishName('');
      setWishQuantity('');
      setWishNotes('');
      setWishSearch('');
      setWishResults([]);
      loadWishlist(selectedCustomer.id);
    } catch {
      toast.error('Error de conexión');
    } finally {
      setWishAdding(false);
    }
  };

  const removeWishlistItem = async (itemId: number) => {
    if (!selectedCustomer) return;
    try {
      const res = await fetch(`/api/customers/${selectedCustomer.id}/wishlist/${itemId}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        toast.error('No se pudo eliminar');
        return;
      }
      setWishlist((prev) => prev.filter((i) => i.id !== itemId));
    } catch {
      toast.error('Error de conexión');
    }
  };

  const fetchCustomers = useCallback(async (query: string) => {
    customersAbortRef.current?.abort();
    const controller = new AbortController();
    customersAbortRef.current = controller;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (query) params.set('q', query);
      params.set('limit', '100');
      const res = await fetch(`/api/customers?${params}`, { signal: controller.signal });
      if (!res.ok) throw new Error('Error al cargar clientes');
      const data = await res.json();
      setCustomers(data.customers || []);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        toast.error('Error al cargar clientes');
      }
    } finally {
      if (customersAbortRef.current === controller) setLoading(false);
    }
  }, []);

  useEffect(() => {
    customersAbortRef.current?.abort();
    const timer = setTimeout(() => fetchCustomers(search), 300);
    return () => {
      clearTimeout(timer);
      customersAbortRef.current?.abort();
    };
  }, [search, fetchCustomers]);

  useEffect(() => {
    if (!wishlistOpen || wishSearch.trim().length < 2) {
      setWishResults([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setWishSearching(true);
      try {
        const res = await fetch(`/api/products?q=${encodeURIComponent(wishSearch.trim())}&limit=8`, {
          signal: controller.signal,
        });
        const data = await res.json();
        setWishResults(res.ok ? data.products || [] : []);
      } catch {
        setWishResults([]);
      } finally {
        if (!controller.signal.aborted) setWishSearching(false);
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [wishSearch, wishlistOpen]);

  const handleAdd = async () => {
    if (!form.name.trim()) { toast.error('Nombre requerido'); return; }
    setSaving(true);
    try {
      const res = await fetch('/api/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success('Cliente creado');
      setShowAddModal(false);
      setForm({ name: '', phone: '', email: '' });
      fetchCustomers(search);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al crear cliente');
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = async () => {
    if (!selectedCustomer || !form.name.trim()) { toast.error('Nombre requerido'); return; }
    setSaving(true);
    try {
      const res = await fetch(`/api/customers/${selectedCustomer.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (!res.ok) throw new Error('Error al actualizar');
      toast.success('Cliente actualizado');
      setShowEditModal(false);
      fetchCustomers(search);
    } catch {
      toast.error('Error al actualizar');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (customer: Customer) => {
    if (!confirm(`Eliminar a ${customer.name}?`)) return;
    try {
      await fetch(`/api/customers/${customer.id}`, { method: 'DELETE' });
      toast.success('Cliente eliminado');
      fetchCustomers(search);
    } catch {
      toast.error('Error al eliminar');
    }
  };

  const handleEnrollFingerprint = async () => {
    if (!selectedCustomer) return;
    setEnrolling(true);
    try {
      const hash = Array.from(crypto.getRandomValues(new Uint8Array(32)))
        .map(b => b.toString(16).padStart(2, '0')).join('');
      const res = await fetch('/api/customers/fingerprint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'enroll', customerId: selectedCustomer.id, fingerprintData: hash }),
      });
      if (!res.ok) throw new Error('Error');
      toast.success('Huella registrada');
      fetchCustomers(search);
      setShowDetailModal(false);
    } catch {
      toast.error('Error al registrar huella');
    } finally {
      setEnrolling(false);
    }
  };

  const getTierProgress = (count: number) => {
    if (count < 10) return count / 10 * 100;
    if (count < 30) return (count - 10) / 20 * 100;
    return 100;
  };

  const openEdit = (customer: Customer) => {
    setSelectedCustomer(customer);
    setForm({ name: customer.name, phone: customer.phone, email: customer.email });
    setShowEditModal(true);
  };

  const openDetail = (customer: Customer) => {
    setSelectedCustomer(customer);
    setShowDetailModal(true);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-h1 font-semibold tracking-tight text-fg">Clientes</h1>
          <p className="mt-1 text-sm text-fg-muted">
            Programa de fidelidad - Gestiona clientes, huellas y descuentos
          </p>
        </div>
        <Button onClick={() => { setForm({ name: '', phone: '', email: '' }); setShowAddModal(true); }} className="bg-primary hover:bg-primary/90">
          <Plus className="mr-2 h-4 w-4" /> Nuevo cliente
        </Button>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-muted" />
        <Input
          placeholder="Buscar por nombre, teléfono o correo…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-10 border-line-strong bg-surface-2 text-fg"
        />
      </div>

      {/* Customer Cards */}
      {loading ? (
        <div className="flex justify-center py-12"><Loader2 className="h-8 w-8 animate-spin text-brand" /></div>
      ) : customers.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 text-fg-subtle">
          <User className="mb-2 h-12 w-12" />
          <p>{search ? 'No se encontraron clientes' : 'No hay clientes registrados'}</p>
        </div>
      ) : (
 <>
        <div className="flex flex-wrap items-center gap-2">
 <Select value={tierFilter} onValueChange={setTierFilter}>
 <SelectTrigger className="h-9 w-[150px]" aria-label="Filtrar por nivel"><SelectValue placeholder="Nivel" /></SelectTrigger>
 <SelectContent>
 <SelectItem value="all">Todos los niveles</SelectItem>
 <SelectItem value="bronze">Bronce</SelectItem>
 <SelectItem value="silver">Plata</SelectItem>
 <SelectItem value="gold">Oro</SelectItem>
 </SelectContent>
 </Select>
 <Select value={sortBy} onValueChange={(v) => setSortBy(v as 'visits' | 'name' | 'spent')}>
 <SelectTrigger className="h-9 w-[170px]" aria-label="Ordenar clientes"><SelectValue placeholder="Ordenar" /></SelectTrigger>
 <SelectContent>
 <SelectItem value="visits">Más visitas</SelectItem>
 <SelectItem value="name">Por nombre (A-Z)</SelectItem>
 <SelectItem value="spent">Mayor gasto</SelectItem>
 </SelectContent>
 </Select>
 {(tierFilter !== 'all' || sortBy !== 'visits') && (
 <Button variant="ghost" size="sm" className="h-9 text-xs" onClick={() => { setTierFilter('all'); setSortBy('visits'); }}>Limpiar</Button>
 )}
 <span className="text-caption text-fg-subtle">{visibleCustomers.length} de {customers.length}</span>
</div>
<div className="grid max-h-[36vh] gap-4 overflow-y-auto pr-1 md:grid-cols-2 lg:grid-cols-3">
          {visibleCustomers.map((c) => (
            <Card
              key={c.id}
              className="cursor-pointer border-line bg-surface-2 hover:border-line-strong transition-colors"
              onClick={() => openDetail(c)}
            >
              <CardContent className="p-5 space-y-3">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="font-semibold text-fg">{c.name}</h3>
                    {c.phone && <p className="text-xs text-fg-muted">{c.phone}</p>}
                    {c.email && <p className="text-xs text-fg-muted">{c.email}</p>}
                  </div>
                  <Badge className={TIER_COLORS[c.tier] || TIER_COLORS.bronze}>
                    {TIER_LABELS[c.tier] || 'Bronce'}
                  </Badge>
                </div>
                <div className="flex items-center gap-4 text-xs text-fg-muted">
                  <span className="flex items-center gap-1"><Star className="h-3 w-3" /> {c.purchaseCount} visitas</span>
                  <span className="flex items-center gap-1"><TrendingUp className="h-3 w-3" /> {formatCurrency(c.totalSpent)}</span>
                </div>
                <Progress value={getTierProgress(c.purchaseCount)} className="h-1.5 bg-line [&>div]:bg-brand" />
                <div className="flex justify-end gap-1">
                  <Button variant="ghost" size="sm" onClick={(e) => { e.stopPropagation(); openWishlist(c); }} className="h-8 text-info-700 hover:text-info-700" title="Lista de medicamentos">
                    <ClipboardList className="h-3.5 w-3.5" />
                  </Button>
                  <Button variant="ghost" size="sm" onClick={(e) => { e.stopPropagation(); openEdit(c); }} className="h-8 text-fg-muted hover:text-fg">
                    <Edit className="h-3.5 w-3.5" />
                  </Button>
                  <Button variant="ghost" size="sm" onClick={(e) => { e.stopPropagation(); handleDelete(c); }} className="h-8 text-fg-muted hover:text-danger-700">
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
 </>
      )}

      {/* Add Modal */}
      <Dialog open={showAddModal} onOpenChange={setShowAddModal}>
        <DialogContent className="border-line bg-surface-2 text-fg">
          <DialogHeader>
            <DialogTitle>Nuevo Cliente</DialogTitle>
            <DialogDescription className="text-fg-muted">Registra un nuevo cliente para el programa de fidelidad</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-4">
            <div className="space-y-2"><Label>Nombre</Label><Input value={form.name} onChange={e => setForm({...form, name: e.target.value})} className="border-line-strong bg-surface text-fg" placeholder="Nombre completo" /></div>
            <div className="space-y-2"><Label>Teléfono</Label><Input value={form.phone} onChange={e => setForm({...form, phone: e.target.value})} className="border-line-strong bg-surface text-fg" placeholder="+52 555 123 4567" /></div>
            <div className="space-y-2"><Label>Correo</Label><Input value={form.email} onChange={e => setForm({...form, email: e.target.value})} className="border-line-strong bg-surface text-fg" placeholder="cliente@email.com" /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAddModal(false)} className="border-line-strong text-fg-muted">Cancelar</Button>
            <Button onClick={handleAdd} disabled={saving} className="bg-primary hover:bg-primary/90">
              {saving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Guardando...</> : 'Crear cliente'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Modal */}
      <Dialog open={showEditModal} onOpenChange={setShowEditModal}>
        <DialogContent className="border-line bg-surface-2 text-fg">
          <DialogHeader>
            <DialogTitle>Editar Cliente</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-4">
            <div className="space-y-2"><Label>Nombre</Label><Input value={form.name} onChange={e => setForm({...form, name: e.target.value})} className="border-line-strong bg-surface text-fg" /></div>
            <div className="space-y-2"><Label>Teléfono</Label><Input value={form.phone} onChange={e => setForm({...form, phone: e.target.value})} className="border-line-strong bg-surface text-fg" /></div>
            <div className="space-y-2"><Label>Correo</Label><Input value={form.email} onChange={e => setForm({...form, email: e.target.value})} className="border-line-strong bg-surface text-fg" /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowEditModal(false)} className="border-line-strong text-fg-muted">Cancelar</Button>
            <Button onClick={handleEdit} disabled={saving} className="bg-primary hover:bg-primary/90">
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null} Guardar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Detail Modal */}
      <Dialog open={showDetailModal} onOpenChange={setShowDetailModal}>
        <DialogContent className="border-line bg-surface-2 text-fg max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <User className="h-5 w-5 text-brand" />
              {selectedCustomer?.name}
            </DialogTitle>
          </DialogHeader>
          {selectedCustomer && (
            <div className="space-y-4 py-2">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="rounded-lg bg-surface-2/50 p-3 text-center">
                  <p className="text-h1 font-semibold tracking-tight text-brand">{selectedCustomer.purchaseCount}</p>
                  <p className="text-xs text-fg-muted">Visitas</p>
                </div>
                <div className="rounded-lg bg-surface-2/50 p-3 text-center">
                  <p className="text-h1 font-semibold tracking-tight text-info-b-700">{formatCurrency(selectedCustomer.totalSpent)}</p>
                  <p className="text-xs text-fg-muted">Total gastado</p>
                </div>
                <div className="rounded-lg bg-surface-2/50 p-3 text-center">
                  <Badge className={TIER_COLORS[selectedCustomer.tier]}>{TIER_LABELS[selectedCustomer.tier]}</Badge>
                  <p className="text-xs text-fg-muted mt-1">Nivel</p>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs text-fg-muted">
                  <span>Progreso: {selectedCustomer.tier === 'gold' ? 'Maximo' : selectedCustomer.purchaseCount < 10 ? `${selectedCustomer.purchaseCount}/10 hacia Plata` : `${selectedCustomer.purchaseCount}/30 hacia Oro`}</span>
                </div>
                <Progress value={getTierProgress(selectedCustomer.purchaseCount)} className="h-2 bg-line [&>div]:bg-brand" />
              </div>

              <div className="space-y-1 text-sm">
                {selectedCustomer.phone && <p className="text-fg-muted">Teléfono: <span className="text-fg">{selectedCustomer.phone}</span></p>}
                {selectedCustomer.email && <p className="text-fg-muted">Correo: <span className="text-fg">{selectedCustomer.email}</span></p>}
                <p className="text-fg-muted">
                  Huella: {selectedCustomer.fingerprintHash ? (
                    <span className="text-brand">Registrada</span>
                  ) : (
                    <span className="text-danger-700">No registrada</span>
                  )}
                </p>
                {selectedCustomer.lastPurchaseAt && (
                  <p className="text-fg-muted">Ultima compra: <span className="text-fg">{new Date(selectedCustomer.lastPurchaseAt).toLocaleDateString()}</span></p>
                )}
              </div>

              <Button
                onClick={handleEnrollFingerprint}
                disabled={enrolling}
                className="w-full bg-surface hover:bg-line text-fg"
              >
                <Fingerprint className="mr-2 h-4 w-4" />
                {enrolling ? 'Registrando...' : selectedCustomer.fingerprintHash ? 'Re-registrar huella' : 'Registrar huella'}
              </Button>

              <Button
                onClick={() => openWishlist(selectedCustomer)}
                className="w-full bg-info-700 hover:bg-info-600 text-canvas"
              >
                <ClipboardList className="mr-2 h-4 w-4" />
                Lista de medicamentos
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Lista de medicamentos del cliente */}
      <Dialog open={wishlistOpen} onOpenChange={(o) => { setWishlistOpen(o); if (!o) setSelectedCustomer(null); }}>
        <DialogContent className="border-line bg-surface-2 text-fg max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ClipboardList className="h-5 w-5 text-info-700" />
              Lista de medicamentos — {selectedCustomer?.name}
            </DialogTitle>
            <DialogDescription className="text-fg-muted">
              Productos que este cliente necesita. Cuando un pedido recibido contenga algo de esta lista,
              aparecerá una alerta hasta que confirmes que su pedido llegó.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Agregar desde inventario */}
            <div className="rounded-md border border-line bg-surface-2/40 p-3 space-y-2">
              <Label className="text-xs text-fg-muted">Agregar producto del inventario</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-muted" />
                <Input
                  placeholder="Buscar por nombre o código..."
                  value={wishSearch}
                  onChange={(e) => setWishSearch(e.target.value)}
                  className="pl-9 border-line-strong bg-surface text-fg"
                />
              </div>
              {wishSearch.trim().length >= 2 && (
                <div className="max-h-40 overflow-y-auto space-y-1">
                  {wishSearching ? (
                    <p className="text-sm text-fg-muted py-2 text-center">Buscando...</p>
                  ) : wishResults.length === 0 ? (
                    <p className="text-sm text-fg-subtle py-2 text-center">Sin resultados</p>
                  ) : (
                    wishResults.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => addWishlistItem(p.id)}
                        disabled={wishAdding}
                        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-md hover:bg-line/60 transition-colors text-left"
                      >
                        <span className="flex-1 min-w-0">
                          <span className="block text-sm text-fg">{p.name}</span>
                          <span className="block text-xs text-fg-subtle font-mono">{p.barcode || '—'}</span>
                        </span>
                        <Plus className="h-4 w-4 text-brand shrink-0" />
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* Agregar manual (producto que no está en inventario) */}
            <div className="rounded-md border border-line bg-surface-2/40 p-3 space-y-2">
              <Label className="text-xs text-fg-muted">Agregar manualmente</Label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
              <div className="sm:col-span-6">
              <Input placeholder="Nombre del medicamento/producto" value={wishName} onChange={(e) => setWishName(e.target.value)} className="border-line-strong bg-surface text-fg" />
              </div>
              <div className="sm:col-span-2">
              <Input type="number" min="1" placeholder="Cant." value={wishQuantity} onChange={(e) => setWishQuantity(e.target.value)} className="border-line-strong bg-surface text-fg" />
              </div>
              <div className="sm:col-span-4">
              <Input placeholder="Notas (opcional)" value={wishNotes} onChange={(e) => setWishNotes(e.target.value)} className="border-line-strong bg-surface text-fg" />
              </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="border-brand-strong/60 text-brand hover:bg-primary/90/10"
                disabled={wishAdding || !wishName.trim()}
                onClick={() => addWishlistItem(null)}
              >
                <Plus className="h-3.5 w-3.5 mr-1" />Agregar a la lista
              </Button>
            </div>

            {/* Lista actual */}
            <div className="space-y-2">
              <Label className="text-xs text-fg-muted">Lista actual ({wishlist.length})</Label>
              {wishlistLoading ? (
                <div className="space-y-2">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <Skeleton key={i} className="h-10 w-full bg-line" />
                  ))}
                </div>
              ) : wishlist.length === 0 ? (
                <p className="text-sm text-fg-subtle py-3 text-center border border-dashed border-line rounded-md">
                  Sin productos en la lista
                </p>
              ) : (
                <div className="space-y-1.5">
                  {wishlist.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-2 rounded-md border border-line bg-surface-2/60 px-3 py-2">
                      <div className="min-w-0">
                        <div className="text-sm text-fg truncate">
                          {item.product ? item.product.name : item.name}
                          {item.quantity && <span className="ml-1.5 text-xs text-fg-muted">×{item.quantity}</span>}
                          {!item.productId && (
                            <span className="ml-2 rounded bg-warn-950/60 px-1.5 py-0.5 text-caption text-warn-700 border border-warn-700/50">sin inventario</span>
                          )}
                        </div>
                        {(item.notes || item.product?.barcode) && (
                          <div className="text-caption text-fg-subtle truncate">
                            {item.product?.barcode ? `${item.product.barcode} · ` : ''}{item.notes}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => removeWishlistItem(item.id)}
                        className="text-danger-700 hover:text-danger-700 shrink-0"
                        title="Quitar de la lista"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" className="border-line-strong text-fg-muted">Cerrar</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
