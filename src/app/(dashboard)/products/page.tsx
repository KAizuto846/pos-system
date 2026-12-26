'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Plus, Pencil, Trash2, PackageOpen, Search, Download, X, Check, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, History, ScanLine, Archive, SlidersHorizontal, TrendingUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PillTabs, PillButton, type PillTabItem } from '@/components/ui/pill-tabs';
import { Input } from '@/components/ui/input';
import { friendlyError } from '@/lib/errors';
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
import { Checkbox } from '@/components/ui/checkbox';
import toast from 'react-hot-toast';
import { BarcodeScanner } from '@/components/BarcodeScanner';
import { ProductThumb, ProductImageEditor } from '@/components/ProductImageEditor';
import { PriceUpdateDialog, type PriceSelectedProduct } from './price-update-dialog';
import { PriceUpdateHistoryDialog } from './price-update-history-dialog';

interface Department {
  id: number;
  name: string;
  description: string;
  active: boolean;
}

interface Supplier {
  id: number;
  name: string;
  active: boolean;
}

interface ProductLineItem {
  id: number;
  productId: number;
  supplierId: number;
  supplierPrice: number | null;
  isPrimary: boolean;
  supplier: Supplier;
}

interface ProductBatchItem {
  id: number;
  productId: number;
  quantity: number;
  expiresAt: string | null;
  costPrice: number;
  createdAt: string;
}

interface Product {
  id: number;
  name: string;
  barcode: string;
  price: number;
  cost: number;
  stock: number;
  minStock: number;
  active: boolean;
  departmentId: number | null;
  supplierId: number | null;
  department: Department | null;
  supplier: Supplier | null;
  productLines: ProductLineItem[];
  batches: ProductBatchItem[];
  soldByBox: boolean;
  unitsPerBox: number | null;
  boxRemainder: number;
  imagePath?: string | null;
  imageUpdatedAt?: string | null;
  pieceChildren: Array<{
    id: number;
    name: string;
    barcode: string;
    price: number;
    cost: number;
    stock: number;
    active: boolean;
  }>;
}

interface FormProductLine {
  supplierId: string;
  supplierPrice: string;
  isPrimary: boolean;
}

interface FormBatch {
  id?: number;
  quantity: string;
  month: string;
  year: string;
  costPrice: string;
  removed?: boolean;
  // Valores originales (solo para lotes existentes) para detectar cambios
  origQuantity?: string;
  origMonth?: string;
  origYear?: string;
  origCostPrice?: string;
}

interface BoxProduct {
  id: number;
  name: string;
  barcode: string;
  price: number;
  cost: number;
  stock: number;
  minStock: number;
  active: boolean;
  soldByBox: boolean;
  unitsPerBox: number | null;
  boxRemainder: number;
  leftoverUnits: number;
}

export default function ProductsPage() {
  const productsAbortRef = useRef<AbortController | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [search, setSearch] = useState('');
  const [filterDepartment, setFilterDepartment] = useState('all');
  const [filterSupplier, setFilterSupplier] = useState('all');
  const [filterActive, setFilterActive] = useState('true');
  const [filterPiece, setFilterPiece] = useState('all');
  const [filterPriceMin, setFilterPriceMin] = useState('');
  const [filterPriceMax, setFilterPriceMax] = useState('');
  const [filterCostMin, setFilterCostMin] = useState('');
  const [filterCostMax, setFilterCostMax] = useState('');
  const [filterStockMin, setFilterStockMin] = useState('');
  const [filterStockMax, setFilterStockMax] = useState('');
  const [filterMinStockMin, setFilterMinStockMin] = useState('');
  const [filterMinStockMax, setFilterMinStockMax] = useState('');
 const [lowStockOnly, setLowStockOnly] = useState(false);
 // FEAT-02: condiciones extra combinables con todo lo demás.
 const [viewOut, setViewOut] = useState(false);
 const [filterNoImage, setFilterNoImage] = useState(false);
 const [filterNoSalesDays, setFilterNoSalesDays] = useState('');
 const [filterExpiringDays, setFilterExpiringDays] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const advancedFields = [filterPriceMin, filterPriceMax, filterCostMin, filterCostMax, filterStockMin, filterStockMax, filterMinStockMin, filterMinStockMax, filterNoSalesDays, filterExpiringDays];
  const advancedActive = advancedFields.filter(Boolean).length;
  const clearAdvanced = () => {
   setFilterPriceMin(''); setFilterPriceMax(''); setFilterCostMin(''); setFilterCostMax('');
   setFilterStockMin(''); setFilterStockMax(''); setFilterMinStockMin(''); setFilterMinStockMax('');
   setFilterNoImage(false); setFilterNoSalesDays(''); setFilterExpiringDays(''); setViewOut(false);
  };
  // Chips de vista (§11): aplican filtros y los reflejan en ?vista= para que
  // el enlace se pueda compartir/recargar.
  const applyQuick = (k: 'all' | 'active' | 'inactive' | 'low' | 'out') => {
   // Los chips solo cambian su propia dimensión (estado / stock bajo / agotados):
   // los departamentos, proveedor, rangos y búsqueda siguen aplicados (AND).
   setLowStockOnly(k === 'low');
   setViewOut(k === 'out');
   setFilterActive(k === 'all' ? 'all' : k === 'inactive' ? 'false' : 'true');
   try {
   const u = new URL(window.location.href);
   u.searchParams.set('vista', k);
   window.history.replaceState(null, '', u.toString());
   } catch {
   // sin URL disponible: solo queda el estado local
   }
  };

 const [counts, setCounts] = useState<{ total: number; active: number; inactive: number; lowStock: number; outOfStock: number } | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [total, setTotal] = useState(0);
  const [jumpPage, setJumpPage] = useState('');
  const [lastVisited, setLastVisited] = useState<{ sig: string; page: number } | null>(null);

  const LIMIT = 50;
  const LAST_PAGE_KEY = 'pos-products-last-page';

  // G4.2: los filtros se reflejan en la URL para poder compartir el enlace.
   useEffect(() => {
   try {
   const sp = new URL(window.location.href).searchParams;
   const dep = sp.get('dep'); if (dep) setFilterDepartment(dep);
   const prov = sp.get('prov'); if (prov) setFilterSupplier(prov);
   const est = sp.get('estado'); if (est) setFilterActive(est);
   const tipo = sp.get('tipo'); if (tipo) setFilterPiece(tipo);
   const pmin = sp.get('precioMin'); if (pmin) setFilterPriceMin(pmin);
   const pmax = sp.get('precioMax'); if (pmax) setFilterPriceMax(pmax);
   const cmin = sp.get('costoMin'); if (cmin) setFilterCostMin(cmin);
   const cmax = sp.get('costoMax'); if (cmax) setFilterCostMax(cmax);
   const smin = sp.get('stockMin'); if (smin) setFilterStockMin(smin);
   const smax = sp.get('stockMax'); if (smax) setFilterStockMax(smax);
   const mmin = sp.get('msMin'); if (mmin) setFilterMinStockMin(mmin);
   const mmax = sp.get('msMax'); if (mmax) setFilterMinStockMax(mmax);
   if ([pmin, pmax, cmin, cmax, smin, smax, mmin, mmax].some(Boolean)) setShowAdvanced(true);
   } catch { /* URL no disponible */ }
   }, []);

   useEffect(() => {
   try {
   const u = new URL(window.location.href);
   const put = (k: string, v: string, def = '') => {
   if (v && v !== def) u.searchParams.set(k, v); else u.searchParams.delete(k);
   };
   put('dep', filterDepartment, 'all');
   put('prov', filterSupplier, 'all');
   put('estado', filterActive, 'true');
   put('tipo', filterPiece, 'all');
   put('precioMin', filterPriceMin); put('precioMax', filterPriceMax);
   put('costoMin', filterCostMin); put('costoMax', filterCostMax);
   put('stockMin', filterStockMin); put('stockMax', filterStockMax);
   put('msMin', filterMinStockMin); put('msMax', filterMinStockMax);
   window.history.replaceState(null, '', u.toString());
   } catch { /* sin URL */ }
   }, [filterDepartment, filterSupplier, filterActive, filterPiece, filterPriceMin, filterPriceMax, filterCostMin, filterCostMax, filterStockMin, filterStockMax, filterMinStockMin, filterMinStockMax]);

   const filtersSig = [
    search, filterDepartment, filterSupplier, filterActive, filterPiece,
    filterPriceMin, filterPriceMax, filterCostMin, filterCostMax,
    filterStockMin, filterStockMax, filterMinStockMin, filterMinStockMax,
 lowStockOnly, viewOut, filterNoImage, filterNoSalesDays, filterExpiringDays,
  ].join('|');

  useEffect(() => {
    try {
      const raw = localStorage.getItem(LAST_PAGE_KEY);
      if (raw) setLastVisited(JSON.parse(raw));
    } catch {
      // Sin último guardado: no se muestra el botón
    }
  }, []);

  // Dialog states
  const [createOpen, setCreateOpen] = useState(false);
 useEffect(() => { if (new URLSearchParams(window.location.search).get('nuevo') === '1') setCreateOpen(true); }, []);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [retireOpen, setRetireOpen] = useState(false);
  const [retireReason, setRetireReason] = useState('unsold');
  const [retireNote, setRetireNote] = useState('');
  const [retireLoading, setRetireLoading] = useState(false);
 const [suggestionsOpen, setSuggestionsOpen] = useState(false);
 // Selección manual para la subida masiva de precios (persiste entre páginas).
 const [selectedMap, setSelectedMap] = useState<Record<number, PriceSelectedProduct>>({});
 const [priceUpdateOpen, setPriceUpdateOpen] = useState(false);
 const [historyOpen, setHistoryOpen] = useState(false);
 const selectedItems = useMemo(() => Object.values(selectedMap), [selectedMap]);
 const toggleProductSelection = useCallback((product: Product) => {
 setSelectedMap((prev) => {
 const next = { ...prev };
 if (next[product.id]) delete next[product.id];
 else next[product.id] = { id: product.id, name: product.name, barcode: product.barcode, price: product.price, cost: product.cost };
 return next;
 });
 }, []);
 const togglePageSelection = useCallback(() => {
 setSelectedMap((prev) => {
 const next = { ...prev };
 const all = products.length > 0 && products.every((p) => prev[p.id]);
 if (all) products.forEach((p) => { delete next[p.id]; });
 else products.forEach((p) => { next[p.id] = { id: p.id, name: p.name, barcode: p.barcode, price: p.price, cost: p.cost }; });
 return next;
 });
 }, [products]);
 // Stock dudoso (§1.4): ids con señal de descuadre + panel de movimientos.
 const [suspectIds, setSuspectIds] = useState<Set<number>>(new Set());
 // Versión de la imagen por producto (para refrescar la miniatura tras subir).
 const [imageVersions, setImageVersions] = useState<Record<number, string | null>>({});
 const [movementsOpen, setMovementsOpen] = useState(false);
 const [movementsProduct, setMovementsProduct] = useState<{ id: number; name: string } | null>(null);
 const [movementsLoading, setMovementsLoading] = useState(false);
 const [movements, setMovements] = useState<Array<{ id: string; delta: number; reason: string; at: string; actorName: string; refType: string | null }>>([]);
 const [movementsSummary, setMovementsSummary] = useState<{ sold30: number; sold90: number; lastSaleAt: string | null; sum: number } | null>(null);
 const [suggestionsLoading, setSuggestionsLoading] = useState(false);
 const [suggestions, setSuggestions] = useState<Array<{
 productId: number; name: string; reason: string; score: number; verdict: string; stock: number;
 penalties: Array<{ reason: string; points: number }>;
}>>([]);
  const [stockOpen, setStockOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);

  // Form state
  const [formName, setFormName] = useState('');
  const [formBarcode, setFormBarcode] = useState('');
  const [formPrice, setFormPrice] = useState('');
  const [formCost, setFormCost] = useState('');
  const [formStock, setFormStock] = useState('');
  const [formMinStock, setFormMinStock] = useState('5');
  const [formSoldByBox, setFormSoldByBox] = useState(false);
  const [formUnitsPerBox, setFormUnitsPerBox] = useState('');
  const [formDepartmentId, setFormDepartmentId] = useState('all');
  const [formProductLines, setFormProductLines] = useState<FormProductLine[]>([]);
  const [formBatches, setFormBatches] = useState<FormBatch[]>([]);
  const [formError, setFormError] = useState('');
  const [formLoading, setFormLoading] = useState(false);

  // Stock adjust
  const [stockAdjust, setStockAdjust] = useState('');
  const [stockWithBatches, setStockWithBatches] = useState(false);
 const [stockReason, setStockReason] = useState('Conteo físico');
 const [stockNote, setStockNote] = useState('');

  // Gestión de cajas (pedidos por cajas, sin producto en inventario)
  const [boxProducts, setBoxProducts] = useState<BoxProduct[]>([]);
  const [boxesOpen, setBoxesOpen] = useState(false);
  const [boxesFilter, setBoxesFilter] = useState('');

  // Camera barcode scanner
  const [scannerOpen, setScannerOpen] = useState(false);
  const handleScan = useCallback((code: string) => {
    setSearch(code);
  }, []);

  const [editingPiece, setEditingPiece] = useState<{ id: number; name: string; barcode: string; price: string; cost: string } | null>(null);

  const filteredBoxProducts = useMemo(() => {
    const q = boxesFilter.trim().toLowerCase();
    if (!q) return boxProducts;
    return boxProducts.filter(
      (b) => b.name.toLowerCase().includes(q) || b.barcode.toLowerCase().includes(q)
    );
  }, [boxProducts, boxesFilter]);

  const fetchProducts = useCallback(async (pageNum: number = 1, append: boolean = false) => {
    productsAbortRef.current?.abort();
    const controller = new AbortController();
    productsAbortRef.current = controller;

    if (append) setLoadingMore(true);
    else setLoading(true);

    const params = new URLSearchParams();
    if (search) params.set('q', search);
    if (filterDepartment !== 'all') params.set('departmentId', filterDepartment);
    if (filterSupplier !== 'all') params.set('supplierId', filterSupplier);
    if (filterActive !== 'all') params.set('active', filterActive);
    if (filterPiece !== 'all') params.set('pieces', filterPiece);
    if (filterPriceMin) params.set('priceMin', filterPriceMin);
    if (filterPriceMax) params.set('priceMax', filterPriceMax);
    if (filterCostMin) params.set('costMin', filterCostMin);
    if (filterCostMax) params.set('costMax', filterCostMax);
    if (filterStockMin) params.set('stockMin', filterStockMin);
    if (filterStockMax) params.set('stockMax', filterStockMax);
    if (filterMinStockMin) params.set('minStockMin', filterMinStockMin);
    if (filterMinStockMax) params.set('minStockMax', filterMinStockMax);
 if (lowStockOnly) params.set('lowStock', 'true');
 if (viewOut) params.set('out', 'true');
 if (filterNoImage) params.set('noImage', 'true');
 if (filterNoSalesDays) params.set('noSalesDays', filterNoSalesDays);
 if (filterExpiringDays) params.set('expiringDays', filterExpiringDays);
    params.set('page', String(pageNum));
    params.set('limit', String(LIMIT));

    try {
      const res = await fetch(`/api/products?${params}`, { signal: controller.signal });
      if (!res.ok) throw new Error('Error al cargar productos');
      const data = await res.json();
      if (data.products) {
        setProducts(prev => append ? [...prev, ...data.products] : data.products);
        setHasMore(data.pagination.hasMore);
        setTotal(data.pagination.total);
        setPage(pageNum);
        try {
          localStorage.setItem(LAST_PAGE_KEY, JSON.stringify({ sig: filtersSig, page: pageNum }));
          setLastVisited({ sig: filtersSig, page: pageNum });
        } catch {
          // localStorage no disponible: no se recuerda la página
        }
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setProducts([]);
      }
    } finally {
      if (productsAbortRef.current === controller) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [search, filterDepartment, filterSupplier, filterActive,
      filterPriceMin, filterPriceMax, filterCostMin, filterCostMax,
      filterStockMin, filterStockMax, filterMinStockMin, filterMinStockMax, lowStockOnly, viewOut, filterNoImage, filterNoSalesDays, filterExpiringDays]);
 const refreshAfterPriceChange = useCallback(() => {
 setSelectedMap({});
 fetchProducts(1, false);
 fetch('/api/products/counts')
 .then((r) => (r.ok ? r.json() : null))
 .then((c) => { if (c && typeof c.total === 'number') setCounts(c); })
 .catch(() => {});
 }, [fetchProducts]);

  const fetchDepartments = () => {
    fetch('/api/departments')
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data)) setDepartments(data.filter((d: Department) => d.active));
      })
      .catch(() => {});
  };

  const fetchSuppliers = () => {
    fetch('/api/suppliers')
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data)) setSuppliers(data.filter((s: Supplier) => s.active));
      })
      .catch(() => {});
  };

  useEffect(() => {
  try {
  const v = new URL(window.location.href).searchParams.get('vista');
  if (v && ['all', 'active', 'inactive', 'low', 'out'].includes(v)) applyQuick(v as 'all' | 'active' | 'inactive' | 'low' | 'out');
 } catch {
  // sin URL disponible
 }
 fetchDepartments();
  fetchSuppliers();
  fetchBoxes();
  fetch('/api/products/counts')
  .then((r) => (r.ok ? r.json() : null))
  .then((c) => { if (c && typeof c.total === 'number') setCounts(c); })
  .catch(() => {});
  return () => productsAbortRef.current?.abort();
  }, []);

  // Debounced search
  useEffect(() => {
    productsAbortRef.current?.abort();
    const timer = setTimeout(() => {
      fetchProducts(1, false);
    }, 300);
    return () => clearTimeout(timer);
  }, [fetchProducts]);

  const goToPage = (p: number) => {
    if (p < 1 || p === page || loading || loadingMore) return;
    fetchProducts(p, false);
  };

  const handleJump = () => {
    const totalPages = Math.max(1, Math.ceil(total / LIMIT));
    const p = parseInt(jumpPage, 10);
    if (isNaN(p)) return;
    setJumpPage('');
    goToPage(Math.min(Math.max(1, p), totalPages));
  };

  const emptyProductLine = (): FormProductLine => ({
    supplierId: 'all',
    supplierPrice: '',
    isPrimary: false,
  });

  const resetForm = () => {
    setFormName('');
    setFormBarcode('');
    setFormPrice('');
    setFormCost('');
    setFormStock('');
    setFormMinStock('5');
    setFormSoldByBox(false);
    setFormUnitsPerBox('');
    setFormDepartmentId('all');
    setFormProductLines([]);
    setFormBatches([]);
    setFormError('');
    setEditingPiece(null);
  };

  const addBatchRow = () => {
    setFormBatches(prev => [...prev, { quantity: '', month: '', year: '', costPrice: '' }]);
  };

  const removeBatchRow = (index: number) => {
    setFormBatches(prev => {
      const updated = prev.map((b, i) => i === index ? { ...b, removed: true } : b);
      return updated.filter(b => !b.removed || b.id !== undefined);
    });
  };

  const updateBatchRow = (index: number, field: keyof FormBatch, value: string) => {
    setFormBatches(prev => prev.map((b, i) => i === index ? { ...b, [field]: value } : b));
  };

  // Suma de piezas en lotes (existentes no eliminados + nuevos)
  const batchTotal = formBatches.reduce(
    (s, b) => s + (b.removed ? 0 : parseInt(b.quantity) || 0),
    0
  );

  const addProductLine = () => {
    setFormProductLines(prev => [...prev, emptyProductLine()]);
  };

  const removeProductLine = (index: number) => {
    setFormProductLines(prev => {
      const updated = prev.filter((_, i) => i !== index);
      // If we removed the primary, make the first remaining one primary
      if (updated.length > 0 && !updated.some(pl => pl.isPrimary)) {
        updated[0].isPrimary = true;
      }
      return updated;
    });
  };

  const updateProductLine = (index: number, field: keyof FormProductLine, value: string | boolean) => {
    setFormProductLines(prev => {
      const updated = prev.map((pl, i) => {
        if (i !== index) return pl;
        return { ...pl, [field]: value };
      });

      // If setting isPrimary to true, ensure no other line is primary
      if (field === 'isPrimary' && value === true) {
        return updated.map((pl, i) => ({
          ...pl,
          isPrimary: i === index ? true : false,
        }));
      }

      // Ensure at least one primary if there are lines
      if (updated.length > 0 && !updated.some(pl => pl.isPrimary)) {
        updated[0].isPrimary = true;
      }

      return updated;
    });
  };

  const getAvailableSuppliers = (currentIndex: number, currentLines: FormProductLine[]) => {
    const selectedIds = currentLines
      .filter((_, i) => i !== currentIndex)
      .map(pl => pl.supplierId)
      .filter(id => id !== 'all');
    return suppliers.filter(s => !selectedIds.includes(String(s.id)));
  };

  const buildProductBody = (includeProductLines: boolean = true) => {
    const body: Record<string, unknown> = {
      name: formName,
      barcode: formBarcode,
      price: parseFloat(formPrice),
      cost: formCost ? parseFloat(formCost) : 0,
      stock: parseInt(formStock || '0'),
      minStock: parseInt(formMinStock || '5'),
      departmentId: formDepartmentId !== 'all' ? parseInt(formDepartmentId) : null,
      active: true,
      soldByBox: formSoldByBox,
      unitsPerBox: formSoldByBox && formUnitsPerBox ? parseInt(formUnitsPerBox) : null,
    };

    if (includeProductLines && formProductLines.length > 0) {
      body.productLines = formProductLines
        .filter(pl => pl.supplierId !== 'all')
        .map(pl => ({
          supplierId: parseInt(pl.supplierId),
          supplierPrice: pl.supplierPrice ? parseFloat(pl.supplierPrice) : null,
          isPrimary: pl.isPrimary,
        }));
      // Also set supplierId on product for backward compat
      const primary = formProductLines.find(pl => pl.isPrimary && pl.supplierId !== 'all')
        || formProductLines.find(pl => pl.supplierId !== 'all');
      if (primary) {
        body.supplierId = parseInt(primary.supplierId);
      }
    } else {
      body.supplierId = null;
    }

    return body;
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setFormLoading(true);

    const res = await fetch('/api/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildProductBody()),
    });

    const data = await res.json();
    setFormLoading(false);

    if (!res.ok) {
      setFormError(friendlyError(data.error, 'No se pudo crear el producto.'));
      return;
    }

    setCreateOpen(false);
    resetForm();
    fetchProducts(1);
    fetchBoxes();
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) return;
    setFormError('');
    setFormLoading(true);

    const body = buildProductBody();
    body.stock = parseInt(formStock, 10) || 0;

    // Lotes: agregar nuevos, actualizar existentes y eliminar marcados.
    // Antes solo se enviaban add/delete, por lo que modificar la caducidad o
    // cantidad de un lote existente se ignoraba silenciosamente.
    const batchOps: Array<{
      action: string;
      id?: number;
      quantity?: number;
      expiresAt?: string | null;
      costPrice?: number | null;
    }> = [];
    for (const b of formBatches) {
      const qty = parseInt(b.quantity);
      const expiresAt = b.month && b.year ? `${b.month}/${b.year}` : null;
      const costPrice = b.costPrice ? parseFloat(b.costPrice) : null;

      if (b.removed && b.id !== undefined) {
        batchOps.push({ action: 'delete', id: b.id });
        continue;
      }
      if (b.removed) continue;

      if (b.id === undefined) {
        // Lote nuevo: solo si tiene cantidad
        if (!Number.isNaN(qty) && qty > 0) {
          batchOps.push({ action: 'add', quantity: qty, expiresAt, costPrice });
        }
        continue;
      }

      // Lote existente: detectar si cambió para enviar 'update'
      const origD = b.origMonth && b.origYear ? `${b.origMonth}/${b.origYear}` : null;
      const changed =
        b.quantity !== b.origQuantity ||
        expiresAt !== origD ||
        (b.costPrice || '') !== (b.origCostPrice || '');
      if (changed) {
        batchOps.push({
          action: 'update',
          id: b.id,
          quantity: Number.isNaN(qty) ? 0 : qty,
          expiresAt,
          costPrice,
        });
      }
    }
    if (batchOps.length > 0) body.batchOps = batchOps;

    const res = await fetch(`/api/products/${selectedProduct.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    setFormLoading(false);
    const data = await res.json();
    if (!res.ok) {
      setFormError(friendlyError(data.error, 'No se pudo guardar el producto.'));
      return;
    }

    // Guardar precio/costo de la unidad suelta (pieza) si aplica
    if (editingPiece) {
      const pieceBody: Record<string, unknown> = {
        price: parseFloat(editingPiece.price),
      };
      if (editingPiece.cost) pieceBody.cost = parseFloat(editingPiece.cost);
      const pieceRes = await fetch(`/api/products/${editingPiece.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pieceBody),
      });
      if (!pieceRes.ok) {
        const pieceData = await pieceRes.json().catch(() => ({}));
        setFormError(pieceData.error || 'Error al guardar el precio de la pieza');
        return;
      }
    }

    setEditOpen(false);
    resetForm();
    setSelectedProduct(null);
    fetchProducts(1);
    fetchBoxes();
  };

  const handleDelete = async () => {
    if (!selectedProduct) return;
    const res = await fetch(`/api/products/${selectedProduct.id}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setDeleteOpen(false);
      setSelectedProduct(null);
      fetchProducts(1);
      fetchBoxes();
      if (data.softDelete) {
        toast.success('Producto desactivado: tiene historial (ventas o pedidos). Se mantiene por integridad de datos.');
      } else {
        toast.success('Producto eliminado correctamente');
      }
    } else {
      toast.error(data.error || 'Error al eliminar producto');
    }
  };

  const handleRetire = async () => {
 if (!selectedProduct) return;
 setRetireLoading(true);
 const res = await fetch(`/api/products/${selectedProduct.id}/retire`, {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ reason: retireReason, note: retireNote }),
 });
 const data = await res.json().catch(() => ({}));
 setRetireLoading(false);
 if (!res.ok) {
 toast.error(data.error || 'No se pudo retirar el producto');
 return;
 }
 setRetireOpen(false);
 setSelectedProduct(null);
 setRetireNote('');
 fetchProducts(1);
 fetchBoxes();
 toast.success(
 data.alreadyRetired
 ? 'El producto ya estaba retirado'
 : data.children && data.children.length > 0
 ? `Producto retirado (junto con ${data.children.length} pieza(s) hija(s)). El historial se conserva.`
 : 'Producto retirado. El historial se conserva.'
 );
 };

 const loadSuggestions = async () => {
 setSuggestionsOpen(true);
 setSuggestionsLoading(true);
 try {
 const res = await fetch('/api/products/retire-suggestions?days=180');
 const data = await res.json().catch(() => ({}));
 if (!res.ok) throw new Error(data.error || 'No se pudieron calcular las sugerencias');
 setSuggestions(Array.isArray(data.suggestions) ? data.suggestions : []);
 } catch (e) {
 toast.error(e instanceof Error ? e.message : 'No se pudieron calcular las sugerencias');
 setSuggestions([]);
 } finally {
 setSuggestionsLoading(false);
 }
 };

 const retireSuggestion = async (productId: number, name: string) => {
 const res = await fetch(`/api/products/${productId}/retire`, {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ reason: 'unsold', note: 'Sugerencia de retiro' }),
 });
 const data = await res.json().catch(() => ({}));
 if (!res.ok) {
 toast.error(data.error || 'No se pudo retirar');
 return;
 }
 toast.success(`Retirado: ${name}`);
 setSuggestions((prev) => prev.filter((s) => s.productId !== productId));
 fetchProducts(1);
 fetchBoxes();
 };

 const openMovements = async (product: { id: number; name: string }) => {
 setMovementsProduct(product);
 setMovementsOpen(true);
 setMovementsLoading(true);
 setMovements([]);
 setMovementsSummary(null);
 try {
 const [movRes, sumRes] = await Promise.all([
 fetch(`/api/products/${product.id}/movements?take=20`),
 fetch(`/api/products/${product.id}/sales-summary`),
 ]);
 const movData = await movRes.json().catch(() => ({}));
 const sumData = await sumRes.json().catch(() => ({}));
 if (movRes.ok) setMovements(Array.isArray(movData.movements) ? movData.movements : []);
 if (sumRes.ok) {
 setMovementsSummary({
 sold30: Number(sumData.sold30) || 0,
 sold90: Number(sumData.sold90) || 0,
 lastSaleAt: sumData.lastSaleAt || null,
 sum: Number(movData.sum) || 0,
 });
 }
 } catch {
 // el diálogo queda vacío; no es crítico
 } finally {
 setMovementsLoading(false);
 }
 };

 const handleStockAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) return;
    setFormLoading(true);
    const res = await fetch(`/api/products/${selectedProduct.id}/stock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ quantity: parseInt(stockAdjust, 10), withBatches: stockWithBatches, reason: stockReason, note: stockNote }),
    });
    const data = await res.json().catch(() => ({}));
    setFormLoading(false);
    if (!res.ok) {
      toast.error(data.error || 'No se pudo ajustar el stock');
      return;
    }
    if (data._clamped) {
      toast.success(`Stock en 0 (se aplicaron ${data._aplicado})`);
    } else {
      toast.success(`Stock actualizado: ${data.stock}`);
    }
    setStockOpen(false);
    setStockAdjust('');
    setSelectedProduct(null);
    fetchProducts(1);
    fetchBoxes();
  };

  // Stock dudoso (§1.4): solo ADMIN puede leer la lista; un 403 se ignora.
 useEffect(() => {
 fetch('/api/products/stock-suspect')
 .then((res) => (res.ok ? res.json() : null))
 .then((data) => {
 if (data && Array.isArray(data.suspects)) {
 setSuspectIds(new Set(data.suspects.map((s: { productId: number }) => s.productId)));
 }
 })
 .catch(() => {});
 }, []);

 const fetchBoxes = useCallback(() => {
    fetch('/api/boxes')
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data.boxes)) setBoxProducts(data.boxes);
      })
      .catch(() => {});
  }, []);

  const handleExportCsv = async () => {
    const params = new URLSearchParams({ format: 'csv' });
    if (search) params.set('q', search);
    if (filterDepartment !== 'all') params.set('departmentId', filterDepartment);
    if (filterSupplier !== 'all') params.set('supplierId', filterSupplier);
    if (filterActive !== 'all') params.set('active', filterActive);
    if (filterPiece !== 'all') params.set('pieces', filterPiece);
    if (filterPriceMin) params.set('priceMin', filterPriceMin);
    if (filterPriceMax) params.set('priceMax', filterPriceMax);
    if (filterCostMin) params.set('costMin', filterCostMin);
    if (filterCostMax) params.set('costMax', filterCostMax);
    if (filterStockMin) params.set('stockMin', filterStockMin);
    if (filterStockMax) params.set('stockMax', filterStockMax);
    if (filterMinStockMin) params.set('minStockMin', filterMinStockMin);
    if (filterMinStockMax) params.set('minStockMax', filterMinStockMax);

    try {
      const res = await fetch(`/api/products/export?${params}`);
      if (!res.ok) throw new Error('Error al exportar');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const filename = res.headers.get('content-disposition')?.match(/filename="?([^";]+)"?/)?.[1] || `inventario-${new Date().toISOString().split('T')[0]}.csv`;
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      toast.error('Error al exportar inventario');
    }
  };

  const openEdit = (product: Product) => {
    setSelectedProduct(product);
    setFormName(product.name);
    setFormBarcode(product.barcode);
    setFormPrice(String(product.price));
    setFormCost(String(product.cost));
    setFormStock(String(product.stock));
    setFormMinStock(String(product.minStock));
    setFormSoldByBox(product.soldByBox);
    setFormUnitsPerBox(product.unitsPerBox ? String(product.unitsPerBox) : '');
    setFormDepartmentId(product.departmentId ? String(product.departmentId) : 'all');

    // Populate batches from product data
    if (product.batches && product.batches.length > 0) {
      setFormBatches(
        product.batches.map(b => {
          const d = b.expiresAt ? new Date(b.expiresAt) : null;
          const month = d ? String(d.getMonth() + 1).padStart(2, '0') : '';
          const year = d ? String(d.getFullYear()) : '';
          const quantity = String(b.quantity);
          const costPrice = b.costPrice ? String(b.costPrice) : '';
          return {
            id: b.id,
            quantity,
            month,
            year,
            costPrice,
            removed: false,
            origQuantity: quantity,
            origMonth: month,
            origYear: year,
            origCostPrice: costPrice,
          };
        })
      );
    } else {
      setFormBatches([]);
    }

    // Populate productLines from product data
    if (product.productLines && product.productLines.length > 0) {
      setFormProductLines(
        product.productLines.map(pl => ({
          supplierId: String(pl.supplierId),
          supplierPrice: pl.supplierPrice ? String(pl.supplierPrice) : '',
          isPrimary: pl.isPrimary,
        }))
      );
    } else if (product.supplier) {
      // Fallback: if no productLines but supplier is set, create a line from it
      setFormProductLines([{
        supplierId: String(product.supplier.id),
        supplierPrice: product.cost ? String(product.cost) : '',
        isPrimary: true,
      }]);
    } else {
      setFormProductLines([]);
    }

    // Pieza por unidad suelta (si el producto es una caja con producto pieza).
    // La pieza es independiente de la caja: solo se edita su precio/costo aquí.
    const piece = product.pieceChildren?.[0];
    if (piece) {
      setEditingPiece({
        id: piece.id,
        name: piece.name,
        barcode: piece.barcode,
        price: String(piece.price),
        cost: piece.cost ? String(piece.cost) : '',
      });
    } else {
      setEditingPiece(null);
    }

    setEditOpen(true);
  };

  // Helper to get display supplier text for a product
  const getSupplierDisplay = (product: Product): string => {
    if (product.productLines && product.productLines.length > 0) {
      const primary = product.productLines.find(pl => pl.isPrimary);
      if (primary) return primary.supplier?.name || '—';
      if (product.productLines.length === 1) {
        return product.productLines[0].supplier?.name || '—';
      }
      return 'Múltiples';
    }
    return product.supplier?.name || '—';
  };

  // Render a suppliers section for a form (used in Create, Edit, and Quick-add)
  const renderSuppliersSection = (isQuickAdd: boolean = false) => (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <Label>Proveedores</Label>
        <Button type="button" variant="outline" size="sm" onClick={addProductLine} className="h-7 text-xs border-dashed">
          <Plus className="h-3 w-3 mr-1" />
          Añadir proveedor
        </Button>
      </div>

      {formProductLines.length === 0 ? (
        <p className="text-xs text-fg-subtle italic">Sin proveedores asignados</p>
      ) : (
        <div className="space-y-2">
          {formProductLines.map((pl, index) => {
          const available = getAvailableSuppliers(index, formProductLines);
          return (
              <div key={index} className="flex items-start gap-2 rounded-md bg-surface-2/50 p-2">
                <div className="flex-1 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label className="text-xs text-fg-muted">Proveedor</Label>
                      <Select
                        value={pl.supplierId}
                        onValueChange={(v) => updateProductLine(index, 'supplierId', v)}
                      >
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue placeholder="Seleccionar" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Seleccionar...</SelectItem>
                          {available.map((s) => (
                            <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-fg-muted">Precio proveedor</Label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        value={pl.supplierPrice}
                        onChange={(e) => updateProductLine(index, 'supplierPrice', e.target.value)}
                        placeholder="0.00"
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <Checkbox
                        checked={pl.isPrimary}
                        onCheckedChange={(checked) => updateProductLine(index, 'isPrimary', checked === true)}
                      />
                      <span className="text-xs text-fg-muted">Principal</span>
                    </label>
                    {!isQuickAdd && (
                      <button
                        type="button"
                        onClick={() => removeProductLine(index)}
                        className="ml-auto text-danger-700 hover:text-danger-700 transition-colors"
                        title="Eliminar proveedor"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {formProductLines.some(pl => pl.supplierId === 'all') && (
        <p className="text-xs text-warn-700">Selecciona un proveedor para cada línea</p>
      )}
    </div>
  );

  // Gestión de cajas: el producto se vende por pieza en el POS pero en los
  // pedidos a proveedores se pide por cajas (no crea producto en inventario).
  const renderBoxManagementSection = () => (
    <div className="space-y-3 rounded-md border border-line bg-surface-2/40 p-3">
      <label className="flex items-center gap-2 cursor-pointer">
        <Checkbox
          checked={formSoldByBox}
          onCheckedChange={(checked) => {
            setFormSoldByBox(checked === true);
            if (checked !== true) setFormUnitsPerBox('');
          }}
        />
        <span className="text-sm text-fg">Se maneja en cajas (pedido por cajas)</span>
      </label>
      {formSoldByBox && (
        <>
          <p className="text-caption text-fg-subtle">
            Se vende al público por pieza, pero en el pedido al proveedor se pide como &quot;Caja de ...&quot;.
            No crea ningún producto en inventario.
          </p>
          <div className="space-y-2">
            <Label>Piezas por caja</Label>
            <Input
              type="number"
              min="1"
              value={formUnitsPerBox}
              onChange={(e) => setFormUnitsPerBox(e.target.value)}
              placeholder="ej. 12"
              required={formSoldByBox}
            />
          </div>
        </>
      )}
    </div>
  );

 // Rail rápido de estado: la píldora activa usa tokens (bg-fg / text-canvas)
 // para que también se lea en tema oscuro.
 const quickStatus = {
  all: filterActive === 'all' && !lowStockOnly && !viewOut,
  active: filterActive === 'true' && !lowStockOnly && !viewOut,
  inactive: filterActive === 'false' && !lowStockOnly && !viewOut,
  low: lowStockOnly,
  out: viewOut,
 };
 const quickItems: PillTabItem[] = [
 { id: 'all', label: 'Todos', count: counts?.total, dotClassName: 'bg-brand' },
 { id: 'active', label: 'Activos', count: counts?.active, dotClassName: 'bg-primary' },
 { id: 'inactive', label: 'Inactivos', count: counts?.inactive, dotClassName: 'bg-fg-subtle' },
 { id: 'low', label: 'Stock bajo', count: counts?.lowStock, dotClassName: 'bg-warn-500' },
 { id: 'out', label: 'Sin stock', count: counts?.outOfStock, dotClassName: 'bg-danger-500' },
 ];
 const quickValue = quickStatus.low ? 'low' : quickStatus.out ? 'out' : quickStatus.inactive ? 'inactive' : quickStatus.all ? 'all' : quickStatus.active ? 'active' : '';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-h1 font-semibold tracking-tight text-fg">Productos</h2>
          <p className="text-sm text-fg-muted mt-1">Administra tu inventario de productos</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={loadSuggestions} className="border-warn-500/50 text-warn-700 hover:bg-warn-100">
 <Archive className="mr-2 h-4 w-4" />
 Sugerencias de retiro
 </Button>
 <Button variant="outline" onClick={handleExportCsv} className="border-brand-strong/50 text-brand hover:bg-primary/90/10">
            <Download className="mr-2 h-4 w-4" />
            Exportar CSV
          </Button>
 <Button variant="outline" onClick={() => setPriceUpdateOpen(true)} className="border-brand-strong/50 text-brand hover:bg-primary/90/10">
 <TrendingUp className="mr-2 h-4 w-4" />
 Subir precios
 </Button>
 <Button
 variant="outline"
 size="icon"
 onClick={() => setHistoryOpen(true)}
 title="Historial de subidas de precio"
 aria-label="Historial de subidas de precio"
 >
 <History className="h-4 w-4" />
 </Button>
          <Dialog open={createOpen} onOpenChange={(o) => { setCreateOpen(o); if (!o) resetForm(); }}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="mr-2 h-4 w-4" />
                Crear Producto
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-lg">
              <DialogHeader>
                <DialogTitle>Crear Producto</DialogTitle>
                <DialogDescription>Añade un nuevo producto al inventario</DialogDescription>
              </DialogHeader>
              <form onSubmit={handleCreate}>
                <div className="grid gap-4 py-4">
                  {formError && (
                   <div role="alert" aria-live="polite" className="rounded-lg border border-danger-200 bg-danger-50 px-4 py-3 text-small text-danger-700 dark:border-danger-800 dark:bg-danger-950/40 dark:text-danger-700">
                   {formError}
                   </div>
                   )}
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="create-name">Nombre</Label>
                      <Input id="create-name" value={formName} onChange={(e) => setFormName(e.target.value)} required />
                      {formName.trim() && /CT\/\(?\d+\)\s*$/i.test(formName.trim()) && (
                        <p className="text-caption text-info-700">
                          Es una caja: se creará automáticamente su producto &quot;Pieza de ...&quot; (código S+código de la caja).
                        </p>
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="create-barcode">Código</Label>
                      <Input id="create-barcode" value={formBarcode} onChange={(e) => setFormBarcode(e.target.value)} />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="create-price">Precio</Label>
                      <Input id="create-price" type="number" step="0.01" min="0" value={formPrice} onChange={(e) => setFormPrice(e.target.value)} required />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="create-cost">Costo</Label>
                      <Input id="create-cost" type="number" step="0.01" min="0" value={formCost} onChange={(e) => setFormCost(e.target.value)} />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="create-stock">Stock</Label>
                      <Input id="create-stock" type="number" min="0" value={formStock} onChange={(e) => setFormStock(e.target.value)} required />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="create-minStock">Stock Mín.</Label>
                      <Input id="create-minStock" type="number" min="0" value={formMinStock} onChange={(e) => setFormMinStock(e.target.value)} />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label>Departamento</Label>
                      <Select value={formDepartmentId} onValueChange={setFormDepartmentId}>
                        <SelectTrigger>
                          <SelectValue placeholder="Seleccionar" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Ninguno</SelectItem>
                          {departments.map((d) => (
                            <SelectItem key={d.id} value={String(d.id)}>{d.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  {renderBoxManagementSection()}
                  {renderSuppliersSection()}
                </div>
                <DialogFooter>
                  <Button type="submit" disabled={formLoading}>
                    {formLoading ? 'Creando...' : 'Crear Producto'}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

 {/* Filtros */}
 <div className="flex flex-col gap-3">
 {/* Buscador: fila exclusiva, sin otros botones alrededor */}
 <div className="relative">
 <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle" />
 <Input
 aria-label="Buscar productos por nombre o código"
 placeholder="Buscar por nombre o código..."
 value={search}
 onChange={(e) => setSearch(e.target.value)}
 className="h-10 w-full pl-10 pr-3 text-body"
 />
 </div>

 {/* Rail de estado (píldoras) + acciones de filtro */}
 <div className="flex flex-wrap items-center justify-between gap-2">
 <PillTabs
 ariaLabel="Filtrar por estado"
 items={quickItems}
 value={quickValue}
 onChange={(v) => applyQuick(v as 'all' | 'active' | 'inactive' | 'low' | 'out')}
 />
 <div className="flex flex-wrap items-center gap-2">
 <PillButton
 aria-expanded={showAdvanced}
 aria-controls="filtros-avanzados"
 active={advancedActive > 0}
 className={showAdvanced && advancedActive === 0 ? 'border-brand-strong/50 bg-brand/10 text-brand-strong dark:text-brand' : undefined}
 onClick={() => setShowAdvanced((v) => !v)}
 >
 <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />
 Más filtros
 {advancedActive > 0 && (
 <span className="min-w-5 rounded-full bg-canvas/20 px-1.5 py-0.5 text-center font-mono text-[11px] leading-none tabular-nums">
 {advancedActive}
 </span>
 )}
 </PillButton>
 <PillButton
 onClick={() => setScannerOpen(true)}
 title="Leer código de barras con la cámara"
 aria-label="Leer código de barras con la cámara"
 >
 <ScanLine className="h-3.5 w-3.5" aria-hidden />
 Escanear
 </PillButton>
 {advancedActive > 0 && (
 <PillButton onClick={clearAdvanced}>
 <X className="h-3.5 w-3.5" aria-hidden />
 Limpiar
 </PillButton>
 )}
 </div>
 </div>

 {showAdvanced && (
 <div id="filtros-avanzados" className="rounded-2xl border border-line bg-surface p-4 shadow-card">
 <div className="mb-3 flex items-center justify-between gap-2">
 <p className="text-small font-semibold text-fg">Filtros avanzados</p>
 <PillButton onClick={() => setShowAdvanced(false)} className="px-2.5 py-1 text-caption">
 <X className="h-3 w-3" aria-hidden />
 Cerrar
 </PillButton>
 </div>
 <div className="grid gap-4 lg:grid-cols-2">
 <fieldset className="rounded-xl border border-line bg-surface-2 p-3">
 <legend className="px-1 text-caption font-semibold text-fg-subtle">Clasificación</legend>
 <div className="grid gap-3 sm:grid-cols-2">
 <div className="space-y-1.5">
 <Label htmlFor="f-depto" className="text-caption text-fg-subtle">Departamento</Label>
 <Select value={filterDepartment} onValueChange={setFilterDepartment}>
 <SelectTrigger id="f-depto" className="h-9 rounded-lg border-line bg-surface">
 <SelectValue placeholder="Departamento" />
 </SelectTrigger>
 <SelectContent>
 <SelectItem value="all">Todos los dptos.</SelectItem>
 {departments.map((d) => (
 <SelectItem key={d.id} value={String(d.id)}>{d.name}</SelectItem>
 ))}
 </SelectContent>
 </Select>
 </div>
 <div className="space-y-1.5">
 <Label htmlFor="f-proveedor" className="text-caption text-fg-subtle">Proveedor</Label>
 <Select value={filterSupplier} onValueChange={setFilterSupplier}>
 <SelectTrigger id="f-proveedor" className="h-9 rounded-lg border-line bg-surface">
 <SelectValue placeholder="Proveedor" />
 </SelectTrigger>
 <SelectContent>
 <SelectItem value="all">Todos los prov.</SelectItem>
 <SelectItem value="none">Sin proveedor</SelectItem>
 {suppliers.map((s) => (
 <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>
 ))}
 </SelectContent>
 </Select>
 </div>
 <div className="space-y-1.5">
 <Label htmlFor="f-estado" className="text-caption text-fg-subtle">Estado</Label>
 <Select value={filterActive} onValueChange={setFilterActive}>
 <SelectTrigger id="f-estado" className="h-9 rounded-lg border-line bg-surface">
 <SelectValue placeholder="Estado" />
 </SelectTrigger>
 <SelectContent>
 <SelectItem value="all">Activos e inactivos</SelectItem>
 <SelectItem value="true">Solo activos</SelectItem>
 <SelectItem value="false">Solo inactivos</SelectItem>
 </SelectContent>
 </Select>
 </div>
 <div className="space-y-1.5">
 <Label htmlFor="f-tipo" className="text-caption text-fg-subtle">Tipo</Label>
 <Select value={filterPiece} onValueChange={setFilterPiece}>
 <SelectTrigger id="f-tipo" className="h-9 rounded-lg border-line bg-surface">
 <SelectValue placeholder="Tipo" />
 </SelectTrigger>
 <SelectContent>
 <SelectItem value="all">Todos los productos</SelectItem>
 <SelectItem value="only">Piezas sueltas</SelectItem>
 </SelectContent>
 </Select>
 </div>
 </div>
 </fieldset>

 <fieldset className="rounded-xl border border-line bg-surface-2 p-3">
 <legend className="px-1 text-caption font-semibold text-fg-subtle">Rangos</legend>
 <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
 <div className="space-y-1.5">
 <Label htmlFor="f-precio-min" className="text-caption text-fg-subtle">Precio mín</Label>
 <Input id="f-precio-min" type="number" step="0.01" min="0" placeholder="0.00" value={filterPriceMin} onChange={(e) => setFilterPriceMin(e.target.value)} className="h-9 rounded-lg border-line bg-surface font-mono tabular-nums" />
 </div>
 <div className="space-y-1.5">
 <Label htmlFor="f-precio-max" className="text-caption text-fg-subtle">Precio máx</Label>
 <Input id="f-precio-max" type="number" step="0.01" min="0" placeholder="0.00" value={filterPriceMax} onChange={(e) => setFilterPriceMax(e.target.value)} className="h-9 rounded-lg border-line bg-surface font-mono tabular-nums" />
 </div>
 <div className="space-y-1.5">
 <Label htmlFor="f-costo-min" className="text-caption text-fg-subtle">Costo mín</Label>
 <Input id="f-costo-min" type="number" step="0.01" min="0" placeholder="0.00" value={filterCostMin} onChange={(e) => setFilterCostMin(e.target.value)} className="h-9 rounded-lg border-line bg-surface font-mono tabular-nums" />
 </div>
 <div className="space-y-1.5">
 <Label htmlFor="f-costo-max" className="text-caption text-fg-subtle">Costo máx</Label>
 <Input id="f-costo-max" type="number" step="0.01" min="0" placeholder="0.00" value={filterCostMax} onChange={(e) => setFilterCostMax(e.target.value)} className="h-9 rounded-lg border-line bg-surface font-mono tabular-nums" />
 </div>
 <div className="space-y-1.5">
 <Label htmlFor="f-stock-min" className="text-caption text-fg-subtle">Stock mín</Label>
 <Input id="f-stock-min" type="number" min="0" placeholder="0" value={filterStockMin} onChange={(e) => setFilterStockMin(e.target.value)} className="h-9 rounded-lg border-line bg-surface font-mono tabular-nums" />
 </div>
 <div className="space-y-1.5">
 <Label htmlFor="f-stock-max" className="text-caption text-fg-subtle">Stock máx</Label>
 <Input id="f-stock-max" type="number" min="0" placeholder="0" value={filterStockMax} onChange={(e) => setFilterStockMax(e.target.value)} className="h-9 rounded-lg border-line bg-surface font-mono tabular-nums" />
 </div>
 <div className="space-y-1.5">
 <Label htmlFor="f-minstock-min" className="text-caption text-fg-subtle">Stock mín. mín</Label>
 <Input id="f-minstock-min" type="number" min="0" placeholder="0" value={filterMinStockMin} onChange={(e) => setFilterMinStockMin(e.target.value)} className="h-9 rounded-lg border-line bg-surface font-mono tabular-nums" />
 </div>
 <div className="space-y-1.5">
 <Label htmlFor="f-minstock-max" className="text-caption text-fg-subtle">Stock mín. máx</Label>
 <Input id="f-minstock-max" type="number" min="0" placeholder="0" value={filterMinStockMax} onChange={(e) => setFilterMinStockMax(e.target.value)} className="h-9 rounded-lg border-line bg-surface font-mono tabular-nums" />
 </div>
 </div>
 </fieldset>
 <fieldset className="rounded-xl border border-line bg-surface-2 p-3 lg:col-span-2">
  <legend className="px-1 text-caption font-semibold text-fg-subtle">Condiciones extra</legend>
  <div className="flex flex-wrap items-end gap-4">
  <label className="flex items-center gap-2 pb-1 text-small text-fg-muted"><input type="checkbox" checked={filterNoImage} onChange={(e) => setFilterNoImage(e.target.checked)} className="h-4 w-4" /> Sin imagen</label>
  <div className="space-y-1.5">
  <Label htmlFor="f-nosales" className="text-caption text-fg-subtle">Sin ventas en (días)</Label>
  <Input id="f-nosales" type="number" min="1" placeholder="ej. 90" value={filterNoSalesDays} onChange={(e) => setFilterNoSalesDays(e.target.value)} className="h-9 w-28 rounded-lg border-line bg-surface font-mono tabular-nums" />
  </div>
  <div className="space-y-1.5">
  <Label htmlFor="f-expiring" className="text-caption text-fg-subtle">Por vencer en (días)</Label>
  <Input id="f-expiring" type="number" min="1" placeholder="ej. 30" value={filterExpiringDays} onChange={(e) => setFilterExpiringDays(e.target.value)} className="h-9 w-28 rounded-lg border-line bg-surface font-mono tabular-nums" />
  </div>
  </div>
  <p className="mt-2 text-caption text-fg-subtle">La vista (píldoras), la búsqueda, clasificación, rangos y estas condiciones se aplican todas a la vez.</p>
 </fieldset>
 </div>
 </div>
 )}
 </div>
           {/* Gestión de piezas: leyenda plegable (texto pequeño, sin tarjeta) */}
           <details className="group text-caption text-fg-subtle">
           <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 text-caption text-fg-muted transition-colors hover:text-fg [&::-webkit-details-marker]:hidden">
           <PackageOpen className="h-3.5 w-3.5 text-info-700" />
           ¿Cómo funciona la gestión de piezas?
           <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
           </summary>
           <p className="mt-1.5 max-w-4xl leading-relaxed">
           Los productos cuyo nombre termina en <span className="font-mono text-fg-muted">CT/(N)</span> (ej. &quot;Paracetamol CT/10&quot;)
           se consideran cajas. Abrir una caja consume 1 de stock y genera &quot;Pieza de ...&quot; con código <span className="font-mono text-fg-muted">S+</span>.
           Al vender piezas sin stock se abre una caja automáticamente.
           </p>
           </details>

      {/* Gestión de cajas */}
      <Card className="border-line bg-surface-2">
        <CardHeader className="pb-3">
          <button
            type="button"
            className="w-full flex items-center justify-between gap-2 text-left"
            onClick={() => setBoxesOpen((v) => !v)}
          >
            <span className="text-base font-semibold leading-none tracking-tight flex items-center gap-2">
              <PackageOpen className="h-4 w-4 text-brand" />
              Gestión de cajas
              <span className="inline-flex items-center rounded-md border border-line-strong px-2 py-0.5 text-caption font-semibold text-fg-muted ml-1">
                {boxProducts.length} productos
              </span>
            </span>
            {boxesOpen ? (
              <ChevronUp className="h-4 w-4 text-fg-muted" />
            ) : (
              <ChevronDown className="h-4 w-4 text-fg-muted" />
            )}
          </button>
          {boxesOpen && (
            <p className="text-xs text-fg-subtle">
              Los productos marcados como <span className="text-fg-muted">&quot;Se maneja en cajas&quot;</span> se venden por
              pieza en el punto de venta, pero en el pedido al proveedor se piden como{' '}
              <span className="text-fg-muted">&quot;Caja de ...&quot;</span>. No crean ningún producto en inventario.
              Las piezas que no completan una caja quedan como sobrante y se acumulan para el siguiente pedido.
            </p>
          )}
        </CardHeader>
        {boxesOpen && (
          <CardContent className="p-0">
            {boxProducts.length === 0 ? (
              <p className="px-4 pb-4 text-xs text-fg-subtle italic">
                Sin productos gestionados por cajas. Márcalo en la edición del producto.
              </p>
            ) : (
              <>
                <div className="px-4 pt-2 pb-3">
                  <Input
                    placeholder="Buscar producto por nombre o código..."
                    value={boxesFilter}
                    onChange={(e) => setBoxesFilter(e.target.value)}
                    className="h-8 text-xs bg-surface border-line"
                  />
                </div>
                <div className="divide-y divide-line/70">
                  {filteredBoxProducts.length === 0 ? (
                    <p className="px-4 py-3 text-xs text-fg-subtle italic">Sin resultados para: {boxesFilter}</p>
                  ) : (
                    filteredBoxProducts.map((box) => (
                      <div key={box.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-fg text-sm truncate">{box.name}</span>
                            <Badge variant="outline" className="text-caption border-brand-strong text-brand">
                              Caja de ...
                            </Badge>
                          </div>
                          <p className="text-xs text-fg-subtle mt-0.5">
                            Piezas por caja: <span className="text-fg-muted">{box.unitsPerBox ?? '—'}</span> · Stock:{' '}
                            <span className={box.stock < 1 ? 'text-danger-700' : 'text-fg-muted'}>{box.stock}</span> · Sobrante
                            (próx. pedido): <span className="text-fg-muted">{box.boxRemainder} piezas</span>
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </CardContent>
        )}
      </Card>

 {selectedItems.length > 0 && (
 <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-4 py-2.5 shadow-card">
 <p className="text-small text-fg">
 <span className="font-mono font-semibold tabular-nums">{selectedItems.length}</span> producto(s) seleccionado(s) para actualizar precios
 </p>
 <div className="flex flex-wrap items-center gap-2">
 <PillButton active onClick={() => setPriceUpdateOpen(true)}>
 <TrendingUp className="h-3.5 w-3.5" aria-hidden />
 Subir precios
 </PillButton>
 <PillButton onClick={() => setSelectedMap({})}>Quitar selección</PillButton>
 </div>
 </div>
 )}
      {/* Table */}
      <Card className="min-w-0 border-line bg-surface-2">
      <CardContent className="p-0">
      {/* min-w-0 + overflow-x-auto: la tabla scrollea por dentro en móvil sin romper la página */}
      <div className="overflow-x-auto">
           <Table containerClassName="max-h-[33vh] overflow-y-auto">
                       <TableHeader>
                         <TableRow>
 <TableHead className="w-8 pr-0">
 <Checkbox
 checked={products.length > 0 && products.every((p) => Boolean(selectedMap[p.id])) ? true : products.some((p) => Boolean(selectedMap[p.id])) ? 'indeterminate' : false}
 onCheckedChange={() => togglePageSelection()}
 aria-label="Seleccionar todos los productos de esta página"
 />
 </TableHead>
                           <TableHead>Nombre</TableHead>
                           <TableHead>Código</TableHead>
                           <TableHead className="text-right">Precio</TableHead>
                           <TableHead className="hidden 2xl:table-cell">Costo</TableHead>
                           <TableHead className="text-right">Stock</TableHead>
                           <TableHead className="hidden 2xl:table-cell">Stock mín.</TableHead>
                           <TableHead>Departamento</TableHead>
                           <TableHead className="hidden 2xl:table-cell">Proveedor</TableHead>
                           <TableHead>Estado</TableHead>
                           <TableHead className="text-right">Acciones</TableHead>
                         </TableRow>
                       </TableHeader>
                       <TableBody>
                         {loading ? (
                           Array.from({ length: 5 }).map((_, i) => (
                             <TableRow key={i}>
                               {Array.from({ length: 11 }).map((_, j) => (
                                 <TableCell key={j}>
                                   <Skeleton className="h-4 w-full bg-line" />
                                 </TableCell>
                               ))}
                             </TableRow>
                           ))
                         ) : products.length === 0 ? (
                           <TableRow>
                             <TableCell colSpan={11} className="py-10 text-center">
                              <p className="text-body font-medium text-fg">No se encontraron productos</p>
                              <p className="mt-1 text-small text-fg-subtle">Prueba con otro término de búsqueda o quita algún filtro.</p>
                              <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="mt-3"
                              onClick={() => {
                              setSearch('');
                              setFilterDepartment('all'); setFilterSupplier('all'); setFilterActive('true'); setFilterPiece('all');
                              setLowStockOnly(false); clearAdvanced();
                              }}
                              >
                              Quitar filtros
                              </Button>
                              </TableCell>
                           </TableRow>
                         ) : (
                           products.map((product) => (
                             <TableRow
 key={product.id}
 tabIndex={0}
 onKeyDown={(e) => {
 if (e.key === 'Enter') { e.preventDefault(); openEdit(product); }
 else if (e.key === 'a' || e.key === 'A') { e.preventDefault(); setSelectedProduct(product); setStockAdjust('0'); setStockWithBatches(false); setStockOpen(true); }
 }}
 className="group focus-visible:bg-surface-3 focus-visible:outline-none"
 >
 <TableCell className="w-8 pr-0">
 <Checkbox
 checked={Boolean(selectedMap[product.id])}
 onCheckedChange={() => toggleProductSelection(product)}
 aria-label={`Seleccionar ${product.name}`}
 />
 </TableCell>
                               <TableCell className="font-medium text-fg">
 <div className="flex items-center gap-2">
 <ProductThumb
 productId={product.id}
 version={imageVersions[product.id] ?? product.imageUpdatedAt ?? null}
 size={32}
 alt={product.name}
 />
 <span className="truncate">{product.name}</span>
 </div>
 </TableCell>
                               <TableCell className="text-fg-muted font-mono text-xs">{product.barcode || '—'}</TableCell>
                               <TableCell className="text-right font-mono tabular-nums text-fg">${product.price.toFixed(2)}</TableCell>
                               <TableCell className="hidden 2xl:table-cell text-right font-mono text-xs text-fg-muted">${product.cost.toFixed(2)}</TableCell>
                               <TableCell>
                                 <Badge
                                  variant={product.stock <= product.minStock ? 'destructive' : 'default'}
                                  className="min-w-12 justify-center font-mono tabular-nums"
                                  title={product.stock <= 0 ? 'Sin existencia' : product.stock <= product.minStock ? `Stock bajo (mínimo ${product.minStock})` : `Stock disponible (mínimo ${product.minStock})`}
                                 >
                                  {product.stock}
                                  </Badge>
                               </TableCell>
                               <TableCell className="hidden 2xl:table-cell text-fg-muted text-xs">{product.minStock}</TableCell>
                               <TableCell className="text-fg-muted">{product.department?.name || '—'}</TableCell>
                               <TableCell className="hidden 2xl:table-cell text-fg-muted">{getSupplierDisplay(product)}</TableCell>
                               <TableCell>
                                 <Badge variant={product.active ? 'default' : 'secondary'}>
                                 {product.active ? 'Activo' : 'Inactivo'}
                                 </Badge>
                                 {suspectIds.has(product.id) && (
                                 <Badge variant="outline" className="ml-1 border-warn-500 text-warn-700" title="Stock dudoso: libro y stock no cuadran, stock negativo o ajustes repetidos">
                                 Dudoso
                                 </Badge>
                                 )}
                               </TableCell>
                               <TableCell className="text-right">
                                 <div className="flex justify-end gap-1">
                                   <Button
                                     variant="ghost" size="icon"
                                     onClick={() => { setSelectedProduct(product); setStockAdjust('0'); setStockWithBatches(false); setStockOpen(true); }}
                                     title="Ajustar stock"
                                    aria-label="Ajustar stock">
                                     <PackageOpen className="h-4 w-4 text-warn-700" />
                                   </Button>
                                   <Button variant="ghost" size="icon" aria-label={`Editar ${product.name}`} onClick={() => openEdit(product)}>
                                   <Pencil className="h-4 w-4 text-fg-muted" />
                                   </Button>
                                   <Button variant="ghost" size="icon"
                                   onClick={() => openMovements({ id: product.id, name: product.name })}
                                   title="Ver movimientos de stock"
                                    aria-label="Ver movimientos de stock">
                                   <History className="h-4 w-4 text-info-700" />
                                   </Button>
                                   <Button variant="ghost" size="icon"
                                   onClick={() => { setSelectedProduct(product); setRetireReason('unsold'); setRetireNote(''); setRetireOpen(true); }}
                                   title="Retirar (conserva el historial)"
                                   disabled={!product.active}
                                    aria-label="Retirar (conserva el historial)">
                                   <Archive className="h-4 w-4 text-warn-700" />
                                   </Button>
                                   <Button variant="ghost" size="icon" aria-label={`Eliminar ${product.name}`} onClick={() => { setSelectedProduct(product); setDeleteOpen(true); }}>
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
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-t border-line px-4 py-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <p className="text-xs text-fg-subtle flex items-center gap-2">
                Página {page} de {Math.max(1, Math.ceil(total / LIMIT))} · {total} productos
                {loadingMore && <span className="h-3 w-3 animate-spin rounded-full border-2 border-fg-muted border-t-transparent" />}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {(() => {
                  const totalPages = Math.max(1, Math.ceil(total / LIMIT));
                  const busy = loading || loadingMore;
                  return (
                    <>
                      {lastVisited && lastVisited.sig === filtersSig && lastVisited.page !== page && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 text-xs"
                          disabled={busy}
                          onClick={() => goToPage(lastVisited.page)}
                          title={`Ir a la última página visitada (${lastVisited.page})`}
                        >
                          <History className="h-3.5 w-3.5 mr-1" />
                          Última visitada: {lastVisited.page}
                        </Button>
                      )}
                      <form
                        className="flex items-center gap-1"
                        onSubmit={(e) => { e.preventDefault(); handleJump(); }}
                      >
                        <Input
                          type="number"
                          min={1}
                          max={totalPages}
                          value={jumpPage}
                          onChange={(e) => setJumpPage(e.target.value)}
                          placeholder="N.º"
                          title="Ir a la página"
                          className="h-8 w-16 text-xs"
                          inputMode="numeric"
                        />
                        <Button
                          type="submit"
                          variant="outline"
                          size="sm"
                          className="h-8 text-xs"
                          disabled={busy || !jumpPage.trim()}
                        >
                          Ir
                        </Button>
                      </form>
                    </>
                  );
                })()}
              </div>
            </div>
            {(() => {
              const totalPages = Math.max(1, Math.ceil(total / LIMIT));
              const maxButtons = 7;
              let pages: number[];
              if (totalPages <= maxButtons) {
                pages = Array.from({ length: totalPages }, (_, i) => i + 1);
              } else {
                const start = Math.max(1, Math.min(page - 3, totalPages - maxButtons + 1));
                pages = Array.from({ length: maxButtons }, (_, i) => start + i);
              }
              const busy = loading || loadingMore;
              return (
                <div className="flex items-center gap-1">
                  <Button variant="outline" size="icon" className="h-8 w-8" disabled={page <= 1 || busy} onClick={() => goToPage(1)} title="Primera página" aria-label="Primera página">
                    <ChevronsLeft className="h-3.5 w-3.5" />
                  </Button>
                  <Button variant="outline" size="icon" className="h-8 w-8" disabled={page <= 1 || busy} onClick={() => goToPage(page - 1)} title="Página anterior" aria-label="Página anterior">
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </Button>
                  {pages.map((p) => (
                    <Button
                      key={p}
                      variant={p === page ? 'default' : 'outline'}
                      size="icon"
                      aria-label={`Ir a la página ${p}`}
 className={`h-8 w-8 text-xs ${p === page ? 'bg-primary hover:bg-primary/90' : ''}`}
                      disabled={busy}
                      onClick={() => goToPage(p)}
                    >
                      {p}
                    </Button>
                  ))}
                  <Button variant="outline" size="icon" className="h-8 w-8" disabled={page >= totalPages || busy} onClick={() => goToPage(page + 1)} title="Página siguiente" aria-label="Página siguiente">
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                  <Button variant="outline" size="icon" className="h-8 w-8" disabled={page >= totalPages || busy} onClick={() => goToPage(totalPages)} title="Última página" aria-label="Última página">
                    <ChevronsRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              );
            })()}
          </div>
        </CardContent>
      </Card>

      {/* Edit Dialog */}
      <Dialog open={editOpen} onOpenChange={(o) => { setEditOpen(o); if (!o) { resetForm(); setSelectedProduct(null); } }}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Editar Producto</DialogTitle>
            <DialogDescription>Actualiza la información del producto</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleEdit}>
            <div className="grid gap-4 py-4">
              {formError && (
               <div role="alert" aria-live="polite" className="rounded-lg border border-danger-200 bg-danger-50 px-4 py-3 text-small text-danger-700 dark:border-danger-800 dark:bg-danger-950/40 dark:text-danger-700">{formError}</div>
               )}
              {selectedProduct && (
              <ProductImageEditor
              productId={selectedProduct.id}
              name={selectedProduct.name}
              version={imageVersions[selectedProduct.id] ?? selectedProduct.imageUpdatedAt ?? null}
              onChanged={(iso) => setImageVersions((prev) => ({ ...prev, [selectedProduct.id]: iso }))}
              />
              )}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Nombre</Label>
                  <Input value={formName} onChange={(e) => setFormName(e.target.value)} required />
                </div>
                <div className="space-y-2">
                  <Label>Código</Label>
                  <Input value={formBarcode} onChange={(e) => setFormBarcode(e.target.value)} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Precio</Label>
                  <Input type="number" step="0.01" min="0" value={formPrice} onChange={(e) => setFormPrice(e.target.value)} required />
                </div>
                <div className="space-y-2">
                  <Label>Costo</Label>
                  <Input type="number" step="0.01" min="0" value={formCost} onChange={(e) => setFormCost(e.target.value)} />
                </div>
              </div>
              {editingPiece && (
                <div className="space-y-3 rounded-md border border-info-800/60 bg-info-950/20 p-3">
                  <div>
                    <Label className="text-fg-muted">Precio por unidad suelta</Label>
                    <p className="text-caption text-fg-subtle mt-0.5">
                      Se guarda en {editingPiece.name} ({editingPiece.barcode})
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label>Precio</Label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        value={editingPiece.price}
                        onChange={(e) => setEditingPiece((p) => p && { ...p, price: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Costo</Label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        value={editingPiece.cost}
                        onChange={(e) => setEditingPiece((p) => p && { ...p, cost: e.target.value })}
                      />
                    </div>
                  </div>
                </div>
              )}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Stock</Label>
                  <Input type="number" min="0" value={formStock} onChange={(e) => setFormStock(e.target.value)} required />
                </div>
                <div className="space-y-2">
                  <Label>Stock Mín.</Label>
                  <Input type="number" min="0" value={formMinStock} onChange={(e) => setFormMinStock(e.target.value)} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Departamento</Label>
                  <Select value={formDepartmentId} onValueChange={setFormDepartmentId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Seleccionar" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Ninguno</SelectItem>
                      {departments.map((d) => (
                        <SelectItem key={d.id} value={String(d.id)}>{d.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {renderBoxManagementSection()}
              {renderSuppliersSection()}
              {/* Batches / Expiration section */}
              <div className="space-y-3 rounded-md border border-line bg-surface-2/40 p-3">
                <div className="flex items-center justify-between">
                  <div>
                    <Label>Lotes / Caducidad</Label>
                    <p className="text-caption text-fg-subtle mt-0.5">
                      Piezas por lote: {batchTotal} · Sin asignar: {Math.max(0, (parseInt(formStock) || 0) - batchTotal)} · Caducidad opcional (día = último del mes)
                    </p>
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={addBatchRow} className="h-7 text-xs border-dashed">
                    <Plus className="h-3 w-3 mr-1" />
                    Agregar lote
                  </Button>
                </div>
                {formBatches.length === 0 ? (
                  <p className="text-xs text-fg-subtle italic">Sin lotes asignados</p>
                ) : (
                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {formBatches.map((b, index) => {
                      const isNew = b.id === undefined;
                      return (
                        <div key={index} className={`grid grid-cols-2 gap-2 items-center sm:grid-cols-12 rounded-md border p-2 ${b.removed ? 'border-danger-200 bg-danger-50 opacity-50' : 'border-line bg-surface-2/60'}`}>
                          <div className="sm:col-span-3 space-y-1">
                            <Label className="text-caption text-fg-subtle">Piezas</Label>
                            <Input type="number" min="0" value={b.quantity} onChange={(e) => updateBatchRow(index, 'quantity', e.target.value)} className="h-7 text-xs" placeholder="0" disabled={b.removed} />
                          </div>
                          <div className="sm:col-span-2 space-y-1">
                            <Label className="text-caption text-fg-subtle">Mes</Label>
                            <Input type="number" min="1" max="12" value={b.month} onChange={(e) => updateBatchRow(index, 'month', e.target.value)} className="h-7 text-xs" placeholder="MM" disabled={b.removed} />
                          </div>
                          <div className="sm:col-span-3 space-y-1">
                            <Label className="text-caption text-fg-subtle">Año</Label>
                            <Input type="number" min="2020" max="2200" value={b.year} onChange={(e) => updateBatchRow(index, 'year', e.target.value)} className="h-7 text-xs" placeholder="AAAA" disabled={b.removed} />
                          </div>
                          <div className="sm:col-span-3 space-y-1">
                            <Label className="text-caption text-fg-subtle">Costo</Label>
                            <Input type="number" step="0.01" min="0" value={b.costPrice} onChange={(e) => updateBatchRow(index, 'costPrice', e.target.value)} className="h-7 text-xs" placeholder={formCost || '0.00'} disabled={b.removed} />
                          </div>
                          <div className="sm:col-span-1 flex justify-end">
                            <button type="button" onClick={() => removeBatchRow(index)} className="text-danger-700 hover:text-danger-700 transition-colors" title={isNew ? 'Quitar lote' : 'Eliminar lote'}>
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
            <DialogFooter>
              <Button type="submit" disabled={formLoading}>
                {formLoading ? 'Guardando...' : 'Guardar Cambios'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Stock Adjustment Dialog */}
      <Dialog open={stockOpen} onOpenChange={setStockOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ajustar Stock</DialogTitle>
            <DialogDescription>
              {selectedProduct?.name} — Stock actual: {selectedProduct?.stock}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleStockAdjust}>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label>Ajuste (usa negativo para reducir)</Label>
                <Input type="number" value={stockAdjust} onChange={(e) => setStockAdjust(e.target.value)} placeholder="ej. 10 o -5" required />
              </div>
              <div className="space-y-2">
              <Label>Motivo del ajuste (obligatorio)</Label>
              <select
              className="h-10 w-full rounded-md border border-line bg-surface px-3 text-body text-fg"
              value={stockReason}
              onChange={(e) => setStockReason(e.target.value)}
              >
              <option>Conteo físico</option>
              <option>Merma</option>
              <option>Caducidad</option>
              <option>Compra no registrada</option>
              <option>Devolución a proveedor</option>
              <option>Otro</option>
              </select>
              <Input value={stockNote} onChange={(e) => setStockNote(e.target.value)} placeholder="Nota opcional (ej. conteo del 15 dic)" maxLength={200} />
              <p className="text-caption text-fg-subtle">El ajuste queda en el libro de movimientos con tu nombre y este motivo.</p>
              </div>
              <label className="flex items-start gap-2 text-xs text-fg-muted">
              <input
              type="checkbox"
              checked={stockWithBatches}
                  onChange={(e) => setStockWithBatches(e.target.checked)}
                  className="mt-0.5 h-4 w-4"
                />
                <span>Dar de baja también las piezas en lotes (necesario si el stock está comprometido en lotes)</span>
              </label>
            </div>
            <DialogFooter>
              <DialogClose asChild><Button variant="secondary">Cancelar</Button></DialogClose>
              <Button type="submit" disabled={formLoading}>
                {formLoading ? 'Ajustando...' : 'Ajustar'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Eliminar Producto</DialogTitle>
            <DialogDescription>
              ¿Seguro que quieres eliminar {selectedProduct?.name}? Se borra por completo.
              Si ya tiene ventas o pedidos, se da de baja y se libera su código de barras:
              deja de aparecer en el POS y no se puede volver a cobrar.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild><Button variant="secondary">Cancelar</Button></DialogClose>
            <Button variant="destructive" onClick={handleDelete}>Eliminar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Retire Dialog: conserva la fila y el historial, libera el código de barras */}
 <Dialog open={retireOpen} onOpenChange={setRetireOpen}>
 <DialogContent>
 <DialogHeader>
 <DialogTitle>Retirar producto</DialogTitle>
 <DialogDescription>
 {selectedProduct?.name} deja de venderse y de aparecer en el POS. NO se borra:
 sus ventas, pedidos y tickets se conservan, y el historial lo sigue mostrando.
 </DialogDescription>
 </DialogHeader>
 <div className="space-y-4 py-2">
 <div className="space-y-2">
 <Label>Motivo</Label>
 <select
 className="h-11 w-full rounded-md border border-line bg-surface px-3 text-body text-fg"
 value={retireReason}
 onChange={(e) => setRetireReason(e.target.value)}
 >
 <option value="unsold">No se surte</option>
 <option value="duplicate">Duplicado</option>
 <option value="error">Error de captura</option>
 <option value="discontinued">Descontinuado</option>
 <option value="other">Otro</option>
 </select>
 </div>
 <div className="space-y-2">
 <Label>Nota (opcional)</Label>
 <Input
 value={retireNote}
 onChange={(e) => setRetireNote(e.target.value)}
 placeholder="ej. el proveedor lo descontinuó"
 maxLength={500}
 />
 </div>
 </div>
 <DialogFooter>
 <DialogClose asChild><Button variant="secondary">Cancelar</Button></DialogClose>
 <Button variant="destructive" onClick={handleRetire} disabled={retireLoading}>
 {retireLoading ? 'Retirando...' : 'Retirar'}
 </Button>
 </DialogFooter>
 </DialogContent>
 </Dialog>

 {/* Sugerencias de retiro: explica cada candidato con sus números */}
 <Dialog open={suggestionsOpen} onOpenChange={setSuggestionsOpen}>
 <DialogContent className="max-w-2xl">
 <DialogHeader>
 <DialogTitle>Sugerencias de retiro</DialogTitle>
 <DialogDescription>
 Productos activos con stock parado o sin ventas en 180 días. Solo sugiere: nada se retira sin que lo confirmes.
 </DialogDescription>
 </DialogHeader>
 <div className="max-h-[420px] space-y-2 overflow-y-auto py-2">
 {suggestionsLoading ? (
 <p className="py-6 text-center text-body text-fg-muted">Calculando…</p>
 ) : suggestions.length === 0 ? (
 <p className="py-6 text-center text-body text-fg-muted">Sin candidatos a retiro.</p>
 ) : (
 suggestions.map((s) => (
 <div key={s.productId} className="flex flex-col gap-2 rounded-md border border-line p-3 sm:flex-row sm:items-center sm:justify-between">
 <div className="min-w-0">
 <p className="truncate text-body font-medium text-fg">
 {s.name}{' '}
 <span className={s.verdict === 'retire' ? 'text-danger-700' : 'text-warn-700'}>
 · {s.score} ({s.verdict === 'retire' ? 'retirar' : 'revisar'})
 </span>
 </p>
 <p className="text-small text-fg-muted">{s.reason}</p>
 {s.penalties.length > 0 && (
 <p className="text-small text-fg-subtle">
 Penalizaciones: {s.penalties.map((p) => `${p.reason} (${p.points})`).join(' · ')}
 </p>
 )}
 </div>
 <Button variant="destructive" size="sm" onClick={() => retireSuggestion(s.productId, s.name)}>
 Retirar
 </Button>
 </div>
 ))
 )}
 </div>
 <DialogFooter>
 <DialogClose asChild><Button variant="secondary">Cerrar</Button></DialogClose>
 </DialogFooter>
 </DialogContent>
 </Dialog>

 {/* Movimientos de stock (§1.4): libro + resumen de ventas */}
 <Dialog open={movementsOpen} onOpenChange={setMovementsOpen}>
 <DialogContent className="max-w-xl">
 <DialogHeader>
 <DialogTitle>Movimientos de stock</DialogTitle>
 <DialogDescription>{movementsProduct?.name}</DialogDescription>
 </DialogHeader>
 <div className="space-y-3 py-2">
 {movementsSummary && (
 <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
 <div className="rounded-md border border-line p-2">
 <p className="text-small text-fg-muted">Vendidos 30 días</p>
 <p className="text-body font-semibold text-fg">{movementsSummary.sold30}</p>
 </div>
 <div className="rounded-md border border-line p-2">
 <p className="text-small text-fg-muted">Vendidos 90 días</p>
 <p className="text-body font-semibold text-fg">{movementsSummary.sold90}</p>
 </div>
 <div className="rounded-md border border-line p-2">
 <p className="text-small text-fg-muted">Libro suma</p>
 <p className="text-body font-semibold text-fg">{movementsSummary.sum}</p>
 </div>
 <div className="rounded-md border border-line p-2">
 <p className="text-small text-fg-muted">Última venta</p>
 <p className="text-body font-medium text-fg">
 {movementsSummary.lastSaleAt ? new Date(movementsSummary.lastSaleAt).toLocaleDateString('es-MX') : 'nunca'}
 </p>
 </div>
 </div>
 )}
 {movementsLoading ? (
 <p className="py-6 text-center text-body text-fg-muted">Cargando…</p>
 ) : movements.length === 0 ? (
 <p className="py-4 text-center text-body text-fg-muted">
 Sin movimientos registrados todavía. Los ajustes manuales de stock sí quedan aquí.
 </p>
 ) : (
 <div className="max-h-[320px] divide-y divide-line overflow-y-auto rounded-md border border-line">
 {movements.map((m) => (
 <div key={m.id} className="flex items-center justify-between gap-3 px-3 py-2 text-body">
 <div className="min-w-0">
 <p className="text-fg">
 <span className={m.delta > 0 ? 'text-ok-700' : 'text-danger-700'}>{m.delta > 0 ? '+' : ''}{m.delta}</span>{' '}
 <span className="text-fg-muted">{m.reason}{m.refType ? ` · ${m.refType}` : ''}</span>
 </p>
 <p className="truncate text-small text-fg-subtle">
 {new Date(m.at).toLocaleString('es-MX')}{m.actorName ? ` · ${m.actorName}` : ''}
 </p>
 </div>
 </div>
 ))}
 </div>
 )}
 </div>
 <DialogFooter>
 <DialogClose asChild><Button variant="secondary">Cerrar</Button></DialogClose>
 </DialogFooter>
 </DialogContent>
 </Dialog>

 {/* Subida masiva de precio público */}
 <PriceUpdateDialog
 open={priceUpdateOpen}
 onOpenChange={setPriceUpdateOpen}
 selectedItems={selectedItems}
 departments={departments}
 suppliers={suppliers}
 onApplied={refreshAfterPriceChange}
 />


 {/* Historial de subidas de precio */}
 <PriceUpdateHistoryDialog
 open={historyOpen}
 onOpenChange={setHistoryOpen}
 onUndone={refreshAfterPriceChange}
 />

 {/* Camera barcode scanner */}
      <BarcodeScanner
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        onDetected={handleScan}
      />
    </div>
  );
}
