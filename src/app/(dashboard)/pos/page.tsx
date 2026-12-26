'use client';

import { TICKET } from "@/lib/palette";
import { applyTaxRate } from "@/lib/tax-math";
import { useState, useEffect, useRef, useCallback } from 'react';
import { Search, ShoppingCart, Plus, Minus, X, Trash2, Loader2, User, Percent, Fingerprint, ScanLine, Printer, FileDown, Pause } from 'lucide-react';
import { useSession } from 'next-auth/react';
import toast from 'react-hot-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Separator } from '@/components/ui/separator';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from '@/components/ui/dialog';
import { usePosStore, CART_TTL_MS, setCartUser, type CartItem } from '@/store/pos-store';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { ProductThumb } from '@/components/ProductImageEditor';
import { EmptyState } from '@/components/ui/empty-state';
import { Kbd } from '@/components/ui/kbd';
import { formatCurrency, cn } from '@/lib/utils';
import { maxDiscountFor, defaultTier, type LoyaltyTierConfig } from '@/lib/loyalty-rules';
import { BarcodeScanner } from '@/components/BarcodeScanner';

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
  loyaltyDiscount?: boolean;
  imageUpdatedAt?: string | null;
  }

interface Customer {
  id: number;
  name: string;
  tier: string;
  purchaseCount: number;
}

interface Department {
  id: number;
  name: string;
}

interface PaymentMethod {
  id: number;
  name: string;
  affectsCash: boolean;
  active: boolean;
}

interface PaginatedResponse {
  products: Product[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasMore: boolean;
  };
}

interface SaleTicket {
  id: number;
  total: number;
  discountTotal: number;
  taxBase?: number;
  taxAmount?: number;
  taxPercentage?: number;
 taxesApplied?: { ruleId: number; name: string; percentage: number; amount: number }[];
  cashReceived?: number;
  change?: number;
  createdAt?: string;
  paymentMethod?: { name: string };
  user?: { name: string };
  items: {
    quantity: number;
    price: number;
    product: { name: string };
  }[];
}

function useDebounce<T>(value: T, delay: number): T {
  const [debouncedValue, setDebouncedValue] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedValue(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debouncedValue;
}

export default function PosPage() {
  const cart = usePosStore((state) => state.cart);
  // Si el carrito cambia entre intentos, la clave de idempotencia se renueva.
  const cartCheckoutSig = cart.map((i) => `${i.productId}:${i.quantity}`).join(',');
  useEffect(() => {
    checkoutKeyRef.current = null;
  }, [cartCheckoutSig]);
  const addItem = usePosStore((state) => state.addItem);
  const removeItem = usePosStore((state) => state.removeItem);
  const updateQuantity = usePosStore((state) => state.updateQuantity);
  const clearCart = usePosStore((state) => state.clearCart);
  const itemCount = usePosStore((state) => state.itemCount);

  const searchRef = useRef<HTMLInputElement>(null);
 const customerInputRef = useRef<HTMLInputElement>(null);
 const cashInputRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const productsAbortRef = useRef<AbortController | null>(null);
  const customersAbortRef = useRef<AbortController | null>(null);
  // Evita añadir dos veces el mismo código cuando el escáner manda Enter
  // antes de que la respuesta del buscador (debounce 300 ms) llegue.
  // `source` distingue qué ruta lo añadió (Enter del lector vs. debounce).
  const scanGuardRef = useRef<{ term: string; at: number; source: 'enter' | 'auto' } | null>(null);
  // Clave de idempotencia del checkout (ADR-0001 §2.6): un reintento por timeout
  // reutiliza la misma clave y el servidor devuelve la venta ya creada.
  const checkoutKeyRef = useRef<string | null>(null);
  const { data: session } = useSession();
  const confirm = useConfirm();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [staleCart, setStaleCart] = useState<CartItem[] | null>(null);
  const [recent, setRecent] = useState<Array<{ productId: number; name: string; barcode: string; price: number; stock: number }>>([]);
 const [popular, setPopular] = useState<Array<{ productId: number; name: string; barcode: string; price: number; stock: number }>>([]);
  const [editingQty, setEditingQty] = useState<number | null>(null);
  const [qtyDraft, setQtyDraft] = useState('');
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerPhone, setNewCustomerPhone] = useState('');
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
 const [activeIdx, setActiveIdx] = useState(0);
 useEffect(() => { if (new URLSearchParams(window.location.search).get('nueva') === '1') { setSearchTerm(''); searchRef.current?.focus(); } }, []);
 const [parkedOpen, setParkedOpen] = useState(false);
 // FEAT-03: la ventana del punto de venta se ajusta sola al alto de la
 // pantalla (nunca queda mas grande que el area visible).
 const posRootRef = useRef<HTMLDivElement>(null);
 const [posFitHeight, setPosFitHeight] = useState<number | null>(null);
 useEffect(() => {
 const fit = () => {
 const el = posRootRef.current;
 if (!el) return;
 const top = Math.max(0, el.getBoundingClientRect().top);
 const h = Math.max(320, Math.floor(window.innerHeight - top));
 setPosFitHeight((prev) => (prev === h ? prev : h));
 };
 fit();
 window.addEventListener('resize', fit);
 return () => window.removeEventListener('resize', fit);
 }, []);
 const [parkedSales, setParkedSales] = useState<Array<{ id: number; items: CartItem[]; customer: { id: number; name: string; tier?: string } | null; createdAt: number }>>([]);

  const confirmAction = useCallback(async (opts: { title: string; body?: string; confirmLabel?: string; destructive?: boolean }) => {
   setConfirmOpen(true);
   try {
   return await confirm(opts);
   } finally {
   setConfirmOpen(false);
   }
  }, [confirm]);

  // G3.5 Cantidad editable en línea (doble clic sobre el número).
  const commitQuantity = (item: { productId: number; quantity: number; stock: number }) => {
   const parsed = Math.floor(Number(qtyDraft));
   if (Number.isFinite(parsed) && parsed >= 1) {
    if (parsed !== item.quantity) updateQuantity(item.productId, parsed);
   }
   setEditingQty(null);
  };
  const [products, setProducts] = useState<Product[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [selectedDepartmentId, setSelectedDepartmentId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [total, setTotal] = useState(0);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [selectedPaymentMethodId, setSelectedPaymentMethodId] = useState<string>('');
 const [couponCode, setCouponCode] = useState('');
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkingOut, setCheckingOut] = useState(false);
  const [cashReceived, setCashReceived] = useState<number | null>(null);
  const [lastSale, setLastSale] = useState<SaleTicket | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [printingTicket, setPrintingTicket] = useState(false);
  const [printerName, setPrinterName] = useState('');
  const [ticketWidth, setTicketWidth] = useState(32);
  const [printServerUrl, setPrintServerUrl] = useState('');
  const [printToken, setPrintToken] = useState('');

  // Loyalty/customer
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerResults, setCustomerResults] = useState<Customer[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [searchingCustomer, setSearchingCustomer] = useState(false);
  const [scanningFingerprint, setScanningFingerprint] = useState(false);

  // Camera barcode scanner
  const [scannerOpen, setScannerOpen] = useState(false);
  const handleScan = useCallback((code: string) => {
    setSearchTerm(code);
    searchRef.current?.focus();
  }, []);

  const debouncedSearch = useDebounce(searchTerm, 300);
  const debouncedCustomerSearch = useDebounce(customerSearch, 300);

  const LIMIT = 50;

  // Fetch products with pagination
  // G3.1 Carrito persistente por usuario: se hidrata cuando ya hay sesión.
  const userId = (session?.user as { id?: string } | undefined)?.id ?? null;
 const parkKey = userId ? `pos-parked-${userId}` : null;
 useEffect(() => {
 if (!parkKey) return;
 try {
 const raw = window.localStorage.getItem(parkKey);
 const arr = raw ? JSON.parse(raw) : [];
 if (Array.isArray(arr)) setParkedSales(arr.filter((x) => x && Date.now() - Number(x.createdAt || 0) < 24 * 3600 * 1000));
 } catch { /* sin almacenamiento */ }
 }, [parkKey]);
 const persistParked = useCallback((next: typeof parkedSales) => {
 setParkedSales(next);
 if (!parkKey) return;
 try { window.localStorage.setItem(parkKey, JSON.stringify(next)); } catch { /* sin almacenamiento */ }
 }, [parkKey, parkedSales]);
 useEffect(() => { setActiveIdx(0); }, [debouncedSearch]);
  useEffect(() => {
   if (!userId) return;
   let alive = true;
   setCartUser(userId);
   void Promise.resolve(usePosStore.persist.rehydrate()).then(() => {
   if (!alive) return;
   const state = usePosStore.getState();
   if (state.cart.length > 0 && state.savedAt && Date.now() - state.savedAt > CART_TTL_MS) {
   setStaleCart(state.cart);
   state.clearCart();
   }
   });
   return () => { alive = false; };
  }, [userId]);

  // Más vendidos (últimos 30 días) para mosaicos rápidos
 useEffect(() => {
 let cancel = false;
 fetch('/api/products/popular')
 .then((r) => (r.ok ? r.json() : { products: [] }))
 .then((d) => {
 if (cancel) return;
 const list = Array.isArray(d.products) ? d.products : [];
 setPopular(list.map((p: { id: number; name: string; barcode: string; price: number; stock: number }) => ({
 productId: p.id, name: p.name, barcode: p.barcode || '', price: p.price, stock: p.stock,
 })));
 })
 .catch(() => {});
 return () => { cancel = true; };
 }, []);

 // G3.3 Recientes de la sesión (últimos 5 productos añadidos) por usuario.
  const recentKey = userId ? `pos-recent-${userId}` : null;
  useEffect(() => {
   if (!recentKey) return;
   try {
   const raw = window.localStorage.getItem(recentKey);
   if (raw) setRecent(JSON.parse(raw));
   } catch { /* almacenamiento corrupto o no disponible */ }
  }, [recentKey]);

  const rememberRecent = useCallback((product: { id: number; name: string; barcode: string; price: number; stock: number }) => {
   if (!recentKey) return;
   setRecent((prev) => {
   const next = [{ productId: product.id, name: product.name, barcode: product.barcode, price: product.price, stock: product.stock }, ...prev.filter((r) => r.productId !== product.id)].slice(0, 5);
   try { window.localStorage.setItem(recentKey, JSON.stringify(next)); } catch { /* sin almacenamiento */ }
   return next;
   });
  }, [recentKey]);

 const fetchProducts = useCallback(async (query: string, pageNum: number, append: boolean) => {
    productsAbortRef.current?.abort();
    const controller = new AbortController();
    productsAbortRef.current = controller;

    await Promise.resolve();
    if (controller.signal.aborted) return;

    if (pageNum === 1) {
      setLoading(true);
      if (!append) setProducts([]);
    }
    else setLoadingMore(true);
    
    try {
      const params = new URLSearchParams();
      if (query) params.set('q', query);
      params.set('view', 'pos');
      params.set('active', 'true');
      if (selectedDepartmentId) params.set('departmentId', String(selectedDepartmentId));
      params.set('page', String(pageNum));
      params.set('limit', String(LIMIT));
      
      const res = await fetch(`/api/products?${params}`, { signal: controller.signal });
      if (!res.ok) throw new Error('Error al cargar productos');
      const data: PaginatedResponse = await res.json();
      
      if (data.products) {
        setProducts(prev => append ? [...prev, ...data.products] : data.products);
        setHasMore(data.pagination.hasMore);
        setTotal(data.pagination.total);
        setPage(pageNum);

        // Escáner de código de barras: si la búsqueda coincide EXACTAMENTE
        // con un código, el producto se agrega solo al carrito y se limpia
        // el campo para poder escanear el siguiente inmediatamente.
        const term = query.trim();
        if (!append && term) {
        const exact = data.products.find((p) => p.barcode === term);
        if (exact) {
        const guard = scanGuardRef.current;
        const alreadyAdded = Boolean(guard && guard.term === term && guard.source === 'enter' && Date.now() - guard.at < 2000);
        if (alreadyAdded) {
        // El Enter del lector ya lo añadió; solo consumir el aviso.
        scanGuardRef.current = null;
        } else {
        scanGuardRef.current = { term, at: Date.now(), source: 'auto' };
        addItem({
        productId: exact.id,
        name: exact.name,
        barcode: exact.barcode,
        price: exact.price,
        stock: exact.stock,
        });
        rememberRecent(exact);
        toast.success(`${exact.name} añadido`, { duration: 1200 });
        }
        setSearchTerm('');
        searchRef.current?.focus();
        }
        }
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        toast.error('Error al cargar productos');
      }
    } finally {
      if (productsAbortRef.current === controller) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [addItem, setSearchTerm, selectedDepartmentId, rememberRecent]);

  useEffect(() => () => {
   productsAbortRef.current?.abort();
   customersAbortRef.current?.abort();
  }, []);

 


  // Initial load / search change resets to page 1
  useEffect(() => {
    const timer = setTimeout(() => fetchProducts(debouncedSearch, 1, false), 0);
    return () => clearTimeout(timer);
  }, [debouncedSearch, fetchProducts]);

  // Enfocar el buscador al abrir la ventana de POS
  useEffect(() => {
    searchRef.current?.focus();
  }, []);

  // Infinite scroll
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;

    const handleScroll = () => {
      if (!hasMore || loadingMore || loading) return;
      const { scrollTop, scrollHeight, clientHeight } = grid;
      if (scrollHeight - scrollTop - clientHeight < 400) {
        fetchProducts(debouncedSearch, page + 1, true);
      }
    };

    grid.addEventListener('scroll', handleScroll);
    return () => grid.removeEventListener('scroll', handleScroll);
  }, [hasMore, loadingMore, loading, debouncedSearch, page, fetchProducts]);

  // Cargar impresora de tickets configurada (Electron)
  useEffect(() => {
    const win = window as unknown as { electronAPI?: { getConfig?: () => Promise<{ ticketPrinter?: string; ticketWidth?: number; printServerUrl?: string; printToken?: string }> } };
    if (win.electronAPI?.getConfig) {
      win.electronAPI.getConfig()
        .then((cfg) => {
          if (cfg.ticketPrinter) setPrinterName(cfg.ticketPrinter);
          if (cfg.ticketWidth) setTicketWidth(cfg.ticketWidth);
          if (cfg.printServerUrl) setPrintServerUrl(cfg.printServerUrl);
          if (cfg.printToken) setPrintToken(cfg.printToken);
        })
        .catch(() => {});
    }
  }, []);

  // Fetch payment methods
  useEffect(() => {
    fetch('/api/payment-methods')
      .then((res) => res.json())
      .then((data: PaymentMethod[]) => {
        if (Array.isArray(data)) {
          const active = data.filter((pm) => pm.active);
          setPaymentMethods(active);
          if (active.length > 0) {
            setSelectedPaymentMethodId(String(active[0].id));
          }
        }
      })
      .catch(() => toast.error('Error al cargar métodos de pago'));
  }, []);

  // Fetch departments for the filter chips
  useEffect(() => {
  fetch('/api/departments')
  .then((res) => res.json())
  .then((data: Department[]) => {
  if (Array.isArray(data)) {
  setDepartments(data.filter((d) => d.name));
  }
  })
  .catch(() => {});
  }, []);

  // Niveles de cliente (DISENO-MEJORAS-13 §10): la configuración vive en la BD;
  // el POS ya no repite porcentajes ni umbrales escritos a mano.
  const [loyaltyTiers, setLoyaltyTiers] = useState<LoyaltyTierConfig[]>([]);
  useEffect(() => {
  let alive = true;
  fetch('/api/loyalty/tiers')
  .then((res) => (res.ok ? res.json() : null))
  .then((data) => {
  if (alive && data && Array.isArray(data.tiers)) setLoyaltyTiers(data.tiers);
  })
  .catch(() => {});
  return () => { alive = false; };
  }, []);

  // Escaneo de código de barras: agrega el producto y limpia el campo
  // para poder escanear el siguiente inmediatamente.
  const handleBarcodeScan = useCallback((product: Product, scannedTerm?: string) => {
  const term = (scannedTerm || product.barcode || '').trim();
  const guard = scanGuardRef.current;
  // El debounce pudo añadirlo mientras la búsqueda exacta iba en camino:
  // consumir el aviso en vez de duplicar la pieza. (Un segundo escaneo real
  // del mismo producto vuelve a pasar por aquí con el aviso ya limpio.)
  if (term && guard && guard.term === term && guard.source === 'auto' && Date.now() - guard.at < 2000) {
  scanGuardRef.current = null;
  setSearchTerm('');
  searchRef.current?.focus();
  return;
  }
  scanGuardRef.current = { term, at: Date.now(), source: 'enter' };
 addItem({
  productId: product.id,
  name: product.name,
  barcode: product.barcode,
  price: product.price,
  stock: product.stock,
  });
  rememberRecent(product);
  toast.success(`${product.name} añadido`, { duration: 1200 });
  setSearchTerm('');
  searchRef.current?.focus();
  }, [addItem, setSearchTerm, rememberRecent]);

   // Resuelve un código escaneado sin depender de la lista visible: el lector
   // teclea el código y manda Enter en milisegundos, antes de que el debounce
   // de 300 ms refresque `products` (antes se añadía el primer resultado viejo).
   const lookupExactBarcode = useCallback(async (rawTerm: string): Promise<Product | null> => {
   const term = rawTerm.trim();
   if (!term) return null;
   const local = products.find((p) => p.barcode && p.barcode === term);
   if (local) return local;
   try {
   const params = new URLSearchParams({
   q: term, field: 'barcode', view: 'pos', active: 'true', page: '1', limit: '200',
   });
   const res = await fetch(`/api/products?${params}`, { cache: 'no-store' });
   if (!res.ok) return null;
   const data: PaginatedResponse = await res.json();
   return (data.products || []).find((p) => p.barcode && p.barcode === term) || null;
   } catch {
   return null;
   }
   }, [products]);

  // Impuesto/recargo por horario: el servidor decide si esta activo
  const [taxRules, setTaxRules] = useState<Array<{ id: number; name: string; percentage: number; active: boolean; status: string; scope: string; scopeValue: number | null; taxConditions?: string; roundAmount?: boolean }>>([]);
  useEffect(() => {
    let alive = true;
    const load = () => {
      fetch('/api/tax/status')
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (alive && data) setTaxRules(Array.isArray(data.rules) ? data.rules : (data.active ? [{ id: 0, name: "Impuesto", percentage: Number(data.percentage) || 0, active: true, status: data.status || "schedule", scope: data.scope || "ALL", scopeValue: data.scopeValue ?? null, taxConditions: data.taxConditions, roundAmount: data.roundAmount }] : []));
        })
        .catch(() => {});
    };
    load();
    const t = setInterval(load, 30000);
    return () => { alive = false; clearInterval(t); };
  }, []);
 const parseTaxConditionsPreview = (raw?: string) => { try { const parsed = raw ? JSON.parse(raw) : []; return Array.isArray(parsed) ? parsed : []; } catch { return []; } };
 const taxedPriceFor = (base: number): number => {
 let price = base;
 for (const rule of taxRules) {
 // Solo reglas que de verdad se van a cobrar: activas, no forzadas a off y
 // sin condiciones que dependan del carrito (MIN_TOTAL, PAYMENT, HOUR_RANGE…).
 // Antes se mostraba el precio con impuesto aunque la regla estuviera
 // desactivada, y la tarjeta decía $12 mientras el cobro era de $10.
 if (!rule.active || rule.percentage <= 0) continue;
 if (rule.status === "forced_off") continue;
 if (parseTaxConditionsPreview(rule.taxConditions).length > 0) continue;
 let matches = true;
 // Sin contexto de producto aquí solo se aplica el alcance general;
 // el total del carrito (taxPreview) sí valida alcance por producto.
 if (rule.scope === "MIN_PRICE") matches = base >= (rule.scopeValue ?? 0);
 if (!matches) continue;
 price = applyTaxRate(price, rule.percentage, rule.roundAmount);
 }
 return price;
 };
 const taxPreview = cart.reduce((acc, item) => {
 const product = products.find((prod) => prod.id === item.productId);
 const base = product?.price ?? item.price;
 let price = base;
 for (const rule of taxRules) {
     if (!rule.active || rule.percentage <= 0) continue;
     // Igual que el servidor (isTaxActive): una regla forzada a off no se cobra.
     if (rule.status === "forced_off") continue;
     const cartTotal = cart.reduce((sum, i) => sum + i.price * i.quantity, 0);
 const conds = parseTaxConditionsPreview(rule.taxConditions);
 let ok = true;
 for (const c of conds) {
 if (c.type === "MIN_TOTAL" && !(cartTotal >= (Number(c.value) || 0))) ok = false;
 if (c.type === "PAYMENT" && selectedPaymentMethodId && String(selectedPaymentMethodId) !== String(c.value)) ok = false;
 if (c.type === "HOUR_RANGE") { const [fromH, toH] = String(c.value).split("-"); if (fromH && toH && /^\d{2}:\d{2}$/.test(fromH) && /^\d{2}:\d{2}$/.test(toH)) { const now = new Date(); const nowMin = now.getHours() * 60 + now.getMinutes(); const f = parseInt(fromH.slice(0, 2), 10) * 60 + parseInt(fromH.slice(3), 10); const t = parseInt(toH.slice(0, 2), 10) * 60 + parseInt(toH.slice(3), 10); const inRange = f <= t ? nowMin >= f && nowMin < t : nowMin >= f || nowMin < t; if (!inRange) ok = false; } }
 if (c.type === "DEPARTMENT" && !cart.some((i) => products.find((prod) => prod.id === i.productId)?.departmentId === Number(c.value))) ok = false;
 if (c.type === "SUPPLIER" && !cart.some((i) => products.find((prod) => prod.id === i.productId)?.supplierId === Number(c.value))) ok = false;
 }
 if (!ok) continue;
 let matches = true;
 if (rule.scope === "SUPPLIER") matches = product?.supplierId != null && product.supplierId === rule.scopeValue;
 if (rule.scope === "DEPARTMENT") matches = product?.departmentId != null && product.departmentId === rule.scopeValue;
 if (rule.scope === "MIN_PRICE") matches = base >= (rule.scopeValue ?? 0);
 if (!matches) continue;
 price = applyTaxRate(price, rule.percentage, rule.roundAmount);
 }
 return { taxedTotal: acc.taxedTotal + price * item.quantity, baseTotal: acc.baseTotal + base * item.quantity };
 }, { taxedTotal: 0, baseTotal: 0 });
 const taxedTotal = taxPreview.taxedTotal;
 const activeTaxRules = taxRules.filter((r) => r.active && r.percentage > 0);

  // Loyalty: calculate discounts per product
  const getCustomerDiscount = (product: Product): number => {
  if (!selectedCustomer || !product.loyaltyDiscount) return 0;
  const tier = loyaltyTiers.find((t) => t.key === selectedCustomer.tier) ?? defaultTier(loyaltyTiers);
  if (!tier) return 0;
  return maxDiscountFor(product.price, product.cost || 0, tier);
  };

  // Loyalty: calculate total discount
  const loyaltyDiscount = cart.reduce((sum, item) => {
    const product = products.find(p => p.id === item.productId);
    if (!product) return sum;
    return sum + getCustomerDiscount(product) * item.quantity;
  }, 0);

  const finalTotal = taxedTotal - loyaltyDiscount;

  // Keyboard shortcuts
  const count = itemCount();

 // FEAT-03: se puede agregar sin stock y guardar en espera, pero cobrar
 // exige existencias. Antes de abrir el cobro se refresca el stock real.
 const refreshCartStocks = async (): Promise<typeof cart | null> => {
 const ids = cart.map((i) => i.productId);
 if (ids.length === 0) return [];
 try {
 const res = await fetch(`/api/products/stock?ids=${ids.join(',')}`, { cache: 'no-store' });
 if (!res.ok) return null;
 const data = await res.json();
 const byId = new Map<number, { stock: number; name?: string }>();
 for (const pr of (data.products || []) as Array<{ id: number; stock: number; name?: string }>) byId.set(pr.id, pr);
 const updated = cart.map((i) => ({ ...i, stock: byId.get(i.productId)?.stock ?? 0 }));
 usePosStore.getState().setCart(updated);
 return updated.filter((i) => i.quantity > i.stock);
 } catch {
 return null;
 }
 };

 const tryOpenCheckout = async () => {
 if (count === 0) return;
 const short = await refreshCartStocks();
 if (short === null) {
 toast.error('No se pudo verificar el stock. Intenta de nuevo.');
 return;
 }
 if (short.length > 0) {
 const detail = short.slice(0, 3).map((it) => `${it.name} (hay ${Math.max(0, it.stock)}, pides ${it.quantity})`).join('; ');
 toast.error(`Sin stock suficiente: ${detail}${short.length > 3 ? ` y ${short.length - 3} más` : ''}. Deja la venta en espera hasta que llegue mercancía.`, { duration: 7000 });
 return;
 }
 setCashReceived(finalTotal);
 setCheckoutOpen(true);
 setTimeout(() => cashInputRef.current?.focus(), 80);
 };

 const clearCartWithUndo = useCallback((message = 'Carrito vaciado') => {
 const snapshot = usePosStore.getState().cart;
 if (snapshot.length === 0) return;
 clearCart();
 toast.custom((toastObj) => (
 <div className="flex items-center gap-3 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg shadow-float">
 <span>{message}</span>
 <button
 type="button"
 onClick={() => { usePosStore.getState().setCart(snapshot); toast.dismiss(toastObj.id); }}
 className="rounded-md bg-primary px-2 py-1 text-caption font-medium text-primary-foreground hover:bg-primary/90"
 >
 Deshacer
 </button>
 </div>
 ), { duration: 8000 });
 }, [clearCart]);
 const [selectedPid, setSelectedPid] = useState<number | null>(null);
  useEffect(() => {
    const handleKeyDown = async (e: KeyboardEvent) => {
     // R3: cualquier diálogo abierto bloquea los atajos de una tecla.
     const dialogOpen = checkoutOpen || receiptOpen || scannerOpen || confirmOpen;
     if (e.key === 'F2') {
     e.preventDefault();
     searchRef.current?.focus();
     }
 if (e.key === 'F4') {
 e.preventDefault();
 if (!dialogOpen) customerInputRef.current?.focus();
 }
     if (e.key === 'F3') {
     e.preventDefault();
     if (count > 0 && !dialogOpen) {
      void tryOpenCheckout();
     }
     }
     if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && document.activeElement === searchRef.current && products.length > 0) {
 e.preventDefault();
 setActiveIdx((i) => {
 const n = products.length;
 return e.key === 'ArrowDown' ? (i + 1) % n : (i - 1 + n) % n;
 });
 return;
 }
 if (e.key === 'Enter' && document.activeElement === searchRef.current) {
 const term = searchTerm.trim();
 if (term) {
 e.preventDefault();
 // 1) Código de barras exacto (lector); 2) resultado resaltado por teclado.
 const exact = await lookupExactBarcode(term);
 if (exact) {
 handleBarcodeScan(exact, term);
 } else if (products.length > 0) {
 const chosen = products[Math.min(Math.max(activeIdx, 0), products.length - 1)];
 if (chosen) handleBarcodeScan(chosen, term);
 }
 }
 }
     const tag = (e.target as HTMLElement | null)?.tagName;
     if (!tag || (tag !== 'INPUT' && tag !== 'TEXTAREA') ) {
     if (e.key === 'Delete' && selectedPid != null && !dialogOpen) {
     e.preventDefault();
     removeItem(selectedPid);
     setSelectedPid(null);
     return;
     }
     if ((e.key === '+' || e.key === '-' ) && selectedPid != null && !dialogOpen) {
     const sel = cart.find((i) => i.productId === selectedPid);
     if (sel) {
     e.preventDefault();
     if (e.key === '+') {
     updateQuantity(sel.productId, sel.quantity + 1);
     } else if (sel.quantity <= 1) {
     setSelectedPid(null);
     } else {
     updateQuantity(sel.productId, sel.quantity - 1);
     }
     }
     }
     if ((e.key === 'n' || e.key === 'N') && !dialogOpen) {
     e.preventDefault();
     if (count > 0) {
 clearCartWithUndo('Venta nueva · carrito vaciado');
 } else {
 searchRef.current?.focus();
 }
 searchRef.current?.focus();
     }
     }
     if (e.key === 'Escape' && !dialogOpen) {
     setSearchTerm('');
     searchRef.current?.focus();
     }
     };
     window.addEventListener('keydown', handleKeyDown);
     return () => window.removeEventListener('keydown', handleKeyDown);
     }, [products, searchTerm, handleBarcodeScan, lookupExactBarcode, count, checkoutOpen, receiptOpen, scannerOpen, confirmOpen, finalTotal, clearCart, selectedPid, cart, removeItem, updateQuantity, confirmAction, activeIdx, clearCartWithUndo, tryOpenCheckout]);

  const handleAddItem = (product: Product) => {
 if (product.stock <= 0) {
  // Se permite agregar al carrito; el cobro queda bloqueado hasta que haya stock.
  toast(`Sin stock por ahora: se agregó al carrito y podrás cobrarlo cuando llegue mercancía`, { id: `sin-stock-${product.id}` });
 }
 if (!product.supplierId) {
      toast(`Sin proveedor: ${product.name}. No podrá generarse la orden de compra.`, {
        icon: '',
      });
    }
    addItem({
     productId: product.id,
     name: product.name,
     barcode: product.barcode,
     price: product.price,
     stock: product.stock,
    });
    rememberRecent(product);
    searchRef.current?.focus();
    };

  // Loyalty: search customers
  useEffect(() => {
    customersAbortRef.current?.abort();
    const query = debouncedCustomerSearch.trim();
    if (query.length < 2 || selectedCustomer) {
      return;
    }

    const controller = new AbortController();
    customersAbortRef.current = controller;

    const searchCustomers = async () => {
      await Promise.resolve();
      if (controller.signal.aborted) return;
      setSearchingCustomer(true);
      try {
        const res = await fetch(`/api/customers?q=${encodeURIComponent(query)}&limit=5`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error('Error al buscar clientes');
        const data = await res.json();
        setCustomerResults(data.customers || []);
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'AbortError')) {
          setCustomerResults([]);
        }
      } finally {
        if (customersAbortRef.current === controller) setSearchingCustomer(false);
      }
    };
    searchCustomers();

    return () => controller.abort();
  }, [debouncedCustomerSearch, selectedCustomer]);

  // Loyalty: simulate fingerprint scan
  const handleFingerprintScan = useCallback(async () => {
   setScanningFingerprint(true);
    try {
      const hash = 'simulado-' + Date.now();
      const res = await fetch('/api/customers/fingerprint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'verify', fingerprintData: hash }),
      });
      const data = await res.json();
      if (data.found && data.customer) {
        setSelectedCustomer(data.customer);
        toast.success(`Cliente: ${data.customer.name} (${data.customer.tier})`);
      } else {
        toast.error('Huella no reconocida');
      }
    } catch { toast.error('Error al escanear huella'); }
     finally { setScanningFingerprint(false); }
     }, []);

     // F5: escanear huella (la pista del botón ya lo anunciaba).
     useEffect(() => {
     const onKey = (e: KeyboardEvent) => {
     if (e.key === 'F5' && !checkoutOpen && !receiptOpen && !confirmOpen) {
     e.preventDefault();
     void handleFingerprintScan();
     }
     };
     window.addEventListener('keydown', onKey);
     return () => window.removeEventListener('keydown', onKey);
     }, [handleFingerprintScan, checkoutOpen, receiptOpen, confirmOpen]);

  // Efectivo recibido / cambio (solo aplica a metodos que afectan caja)
  const selectedPaymentMethod = paymentMethods.find(
    (pm) => String(pm.id) === selectedPaymentMethodId
  );
  const isCashMethod = selectedPaymentMethod?.affectsCash ?? true;
  const change = cashReceived !== null && isCashMethod
    ? Math.max(0, Math.round((cashReceived - finalTotal) * 100) / 100)
    : null;
  const hasEnoughCash = cashReceived !== null && cashReceived >= finalTotal;

  const handleCheckout = async () => {
  const shortNow = cart.filter((it) => it.quantity > it.stock);
  if (shortNow.length > 0) {
   toast.error(`Sin stock suficiente: ${shortNow.slice(0, 3).map((it) => `${it.name} (hay ${Math.max(0, it.stock)}, pides ${it.quantity})`).join('; ')}. Deja la venta en espera.`, { duration: 7000 });
   return;
  }
    if (!selectedPaymentMethodId) {
      toast.error('Selecciona un metodo de pago');
      return;
    }

    if (isCashMethod && !hasEnoughCash) {
      toast.error('El efectivo recibido es insuficiente');
      return;
    }

    setCheckingOut(true);
    try {
      // La clave se mantiene mientras el carrito no cambie: si el primer intento
      // se cortó por red, el reintento no duplica la venta.
      if (!checkoutKeyRef.current) {
        checkoutKeyRef.current =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `chk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      }
      const payload = {
        items: cart.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          price: item.price,
        })),
        paymentMethodId: parseInt(selectedPaymentMethodId, 10),
        total: finalTotal,
        discountTotal: loyaltyDiscount,
        couponCode: couponCode.trim() || undefined,
        customerId: selectedCustomer?.id || null,
        cashReceived: isCashMethod && cashReceived !== null ? cashReceived : null,
        change: isCashMethod && change !== null ? change : null,
        idempotencyKey: checkoutKeyRef.current,
      };

      const res = await fetch('/api/sales', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({ error: 'Error al crear venta' }));
        const detail = typeof errData.detail === 'string' && errData.detail.trim() ? ` (${errData.detail})` : '';
        throw new Error((errData.error || 'Error al crear venta') + detail);
      }

      const sale: SaleTicket = await res.json();
      checkoutKeyRef.current = null;
      setLastSale(sale);
      toast.success('Venta realizada con exito');
      clearCart();
      setSelectedCustomer(null);
      setCheckoutOpen(false);
      if (sale?.id) {
        setTimeout(() => setReceiptOpen(true), 150);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error al crear venta';
      toast.error(message);
    } finally {
      setCheckingOut(false);
    }
  };

  // Guarda el ticket como archivo de texto plano (.txt) listo para imprimir
  // en la impresora de tickets, o como HTML para imprimir desde el navegador.
  const handleSaveTicket = (sale: SaleTicket, format: 'txt' | 'html' = 'txt') => {
    const text = buildPlainTextTicket(sale, ticketWidth);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    if (format === 'html') {
      const html = buildTicketHtml(sale, text);
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ticket-${sale.id}-${stamp}.html`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } else {
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ticket-${sale.id}-${stamp}.txt`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    }
    toast.success('Ticket guardado como archivo');
  };

  // Imprime el ticket. Estrategia en orden:
  // 1) Servidor remoto configurado (printServerUrl, app Electron en otra
  //    maquina / Windows): POST con token al server del HOST (la impresora
  //    USB esta pegada ahi). Funciona via Funnel desde cualquier red.
  // 2) Servidor local (POST /api/print/ticket): mismo host, cualquier navegador.
  // 3) Electron (printPlainText): impresora instalada en la misma maquina.
  // 4) window.print(): ultimo recurso (dialogo del navegador).
  const handlePrintSale = async (sale: SaleTicket) => {
    setPrintingTicket(true);
    try {
      const text = buildPlainTextTicket(sale, ticketWidth);

      // 1) Server remoto (Electron configurado con printServerUrl)
      if (printServerUrl) {
        try {
          const url = printServerUrl.replace(/\/+$/, '') + '/api/print/ticket';
          const res = await fetch(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(printToken ? { 'x-print-token': printToken } : {}),
            },
            body: JSON.stringify({ text }),
          });
          if (res.ok) {
            toast.success('Ticket impreso');
            return;
          }
          const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
          toast.error(`Impresora remota: ${err.error || 'error'}`);
          return;
        } catch (e) {
          toast.error(`No se pudo conectar con el servidor de impresión (${printServerUrl})`);
          return;
        }
      }

      // 2) Server local (misma maquina)
      try {
        const res = await fetch('/api/print/ticket', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text }),
        });
        if (res.ok) {
          toast.success('Ticket impreso');
          return;
        }
      } catch {
        // Sin conexion con el server: seguir con los otros metodos.
      }

      // 3) Electron
      const win = window as unknown as {
        electronAPI?: { printPlainText?: (text: string, printer: string) => Promise<{ ok: boolean; error?: string }> };
      };
      if (printerName && win.electronAPI?.printPlainText) {
        const res = await win.electronAPI.printPlainText(text, printerName);
        if (res?.ok) toast.success('Ticket impreso');
        else toast.error(res?.error || 'No se pudo imprimir el ticket');
        return;
      }
      // 4) Navegador
      printTicketHtml(sale);
    } finally {
      setPrintingTicket(false);
    }
  };

  return (
    <div ref={posRootRef} style={posFitHeight ? { height: posFitHeight } : undefined} className="relative -m-4 flex min-h-0 flex-col gap-0 overflow-hidden lg:-m-6">
 {/* Barra de pistas de teclado (idea 13) */}
 <div className="order-last flex justify-center border-t border-line bg-surface px-3 py-1.5">
 <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 text-caption text-fg-muted">
 <span className="flex items-center gap-1"><Kbd>F2</Kbd> buscar</span>
 <span className={cn('flex items-center gap-1', count === 0 && 'opacity-40')}><Kbd>F3</Kbd> cobrar</span>
 <span className={cn('flex items-center gap-1', count === 0 && 'opacity-40')}><Kbd>N</Kbd> nueva venta</span>
 <span className={cn('flex items-center gap-1', selectedPid == null && 'opacity-40')}><Kbd>Supr</Kbd> quitar</span>
 <span className={cn('flex items-center gap-1', selectedPid == null && 'opacity-40')}><Kbd>+/−</Kbd> cantidad</span>
 <span className="flex items-center gap-1"><Kbd>F4</Kbd> cliente</span>
 <span className="flex items-center gap-1"><Kbd>F5</Kbd> huella</span>
 <span className="flex items-center gap-1"><Kbd>Esc</Kbd> limpiar</span>
 </div>
 </div>
      {/* Buscador: en flujo, no flotando sobre el carrito */}
 <div className="relative z-20 flex justify-center border-b border-line bg-surface px-4 py-3">
 <div className="relative w-full max-w-2xl">
 {/* Barra de búsqueda */}
 <div className="flex items-center gap-1.5 rounded-xl border border-line bg-surface p-1.5 shadow-card">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brand" />
              <Input
                ref={searchRef}
                placeholder="Buscar producto o código..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="h-10 border-line bg-surface/70 pl-9 pr-3 text-fg placeholder:text-fg-subtle focus-visible:ring-brand"
              />
            </div>
            {searchTerm && (
              <button
                type="button"
                onClick={() => { setSearchTerm(''); searchRef.current?.focus(); }}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-line text-fg-muted hover:bg-line-strong hover:text-fg transition-colors"
                title="Limpiar búsqueda"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-9 w-9 shrink-0 border-line-strong"
              title="Leer código de barras con la cámara"
 aria-label="Leer código de barras con la cámara"
              onClick={() => setScannerOpen(true)}
            >
              <ScanLine className="h-4 w-4" />
            </Button>
            <Kbd className="hidden sm:inline-flex">F2</Kbd>
          </div>

          {/* Results — only visible when there's a search */}
          {searchTerm && (
            <div className="absolute left-0 right-0 top-full z-30 mt-2 overflow-hidden rounded-xl border border-line/70 bg-surface/60 shadow-float backdrop-blur-md">
              {/* Department chips */}
              {departments.length > 0 && (
                <div className="flex gap-2 overflow-x-auto border-b border-surface-2 px-3 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  <button
                    type="button"
                    onClick={() => setSelectedDepartmentId(null)}
                    className={cn(
                      'shrink-0 rounded-md border px-3 py-1 text-xs font-medium transition-colors',
                      selectedDepartmentId === null
                        ? 'border-brand-strong bg-primary text-primary-foreground'
                        : 'border-line-strong bg-surface-2/60 text-fg-muted hover:bg-line/60'
                    )}
                  >
                    Todos
                  </button>
                  {departments.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setSelectedDepartmentId(d.id)}
                      className={cn(
                        'shrink-0 rounded-md border px-3 py-1 text-xs font-medium transition-colors',
                        selectedDepartmentId === d.id
                          ? 'border-brand-strong bg-primary text-primary-foreground'
                          : 'border-line-strong bg-surface-2/60 text-fg-muted hover:bg-line/60'
                      )}
                    >
                      {d.name}
                    </button>
                  ))}
                </div>
              )}

              {/* Results count */}
              <div role="status" aria-live="polite" className="px-3 pt-2 text-small text-fg-subtle">
               {total > 0 ? `Mostrando ${products.length} de ${total} resultados` : 'Buscando…'}
               </div>

              {/* Product list */}
              <div ref={gridRef} className="max-h-[55vh] overflow-y-auto p-2">
                {loading ? (
                  <div className="space-y-2">
                    {Array.from({ length: 12 }).map((_, i) => (
                      <div key={i} className="flex items-center gap-3 rounded-lg border border-line/70 bg-surface-2/50 px-3 py-2.5">
                        <Skeleton className="h-4 w-1/3 bg-line" />
                        <Skeleton className="h-5 w-1/6 bg-line" />
                        <Skeleton className="h-6 w-16 bg-line" />
                        <Skeleton className="h-8 w-20 bg-line" />
                      </div>
                    ))}
                  </div>
                ) : products.length === 0 ? (
                  <EmptyState
                   icon={Search}
                   title="No se encontraron productos"
                   hint={`Nada coincide con «${searchTerm}». Prueba con otra palabra o escanea el código de barras.`}
                   />
                ) : (
                  <>
                    <div className="space-y-1.5">
                      {products.map((product, idx) => {
 const soldOut = product.stock <= 0;
 return (
 <div
 key={product.id}
 onMouseEnter={() => setActiveIdx(idx)}
 className={cn(
 'flex items-center gap-3 rounded-lg border px-3 py-2 transition-colors',
 idx === activeIdx
 ? 'border-brand-strong bg-surface-3/80'
 : soldOut
 ? 'border-warn-800/40 bg-warn-950/20'
 : 'border-line/70 bg-surface-2/50 hover:border-brand-strong/50 hover:bg-line/60'
 )}
 >
                            <ProductThumb productId={product.id} version={product.imageUpdatedAt} size={32} alt={product.name} />
                             <div className="min-w-0 flex-1">
                             <p className="text-sm font-semibold leading-snug text-fg">
                             {product.name}
                             </p>
                              {product.barcode && (
                                <p className="mt-0.5 truncate font-mono text-caption text-fg-subtle">
                                  {product.barcode}
                                </p>
                              )}
                            </div>
                            <span className="shrink-0 text-sm font-semibold text-brand">
                              {formatCurrency(taxedPriceFor(product.price))}
                            </span>
                            <Badge
                              variant={soldOut ? 'destructive' : product.stock <= (product.minStock || 5) ? 'secondary' : 'outline'}
                              className="w-[74px] shrink-0 justify-center text-xs"
                            >
                              {soldOut
                                ? 'Sin stock'
                                : `${product.stock} uds.`}
                            </Badge>
                            <Button
                              size="sm"
                              onClick={() => handleAddItem(product)}
                              className="h-8 w-[84px] shrink-0 bg-primary text-xs font-semibold text-brand hover:bg-primary/90"
                            >
                              <Plus className="mr-1 h-3.5 w-3.5" />
                              Agregar
                            </Button>
                          </div>
                        );
                      })}
                    </div>

                    {/* Loading more indicator */}
                    {loadingMore && (
                      <div className="flex items-center justify-center py-6">
                        <Loader2 className="h-5 w-5 animate-spin text-brand" />
                        <span className="ml-2 text-sm text-fg-muted">Cargando más productos...</span>
                      </div>
                    )}

                    {!hasMore && products.length > 0 && (
                      <div className="py-4 text-center text-xs text-line-strong">
                        — Todos los productos cargados ({total} en total) —
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Full Screen Cart — Venta Actual */}
      <div className="flex min-h-0 w-full flex-1 flex-col">
        {/* Cart Header */}
        <div className="flex items-center justify-between border-b border-line bg-surface-2/60 px-6 py-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-fg">
             Venta Actual
            {count > 0 && (
              <Badge variant="default" className="ml-1 rounded-full px-2 py-0 text-xs">
                {count}
              </Badge>
            )}
          </h2>
          {count > 0 && (
 <div className="flex items-center gap-1">
 <Button
 variant="ghost"
 size="sm"
 onClick={() => {
 const entry = { id: Date.now(), items: cart, customer: selectedCustomer ? { id: selectedCustomer.id, name: selectedCustomer.name, tier: selectedCustomer.tier } : null, createdAt: Date.now() };
 persistParked([entry, ...parkedSales]);
 clearCart();
 setSelectedCustomer(null);
 toast.success('Venta dejada en espera');
 }}
 className="h-8 text-xs text-fg-muted"
 title="Guardar el carrito y atender a otro cliente"
 >
 <Pause className="mr-1 h-3.5 w-3.5" /> En espera
 </Button>
 <Button
 variant="ghost"
 size="sm"
 onClick={() => clearCartWithUndo('Carrito vaciado')}
 className="h-8 text-xs text-fg-muted hover:text-danger-700"
 >
 <Trash2 className="mr-1 h-3.5 w-3.5" />
 Vaciar
 </Button>
 </div>
 )}
 {parkedSales.length > 0 && (
 <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => setParkedOpen(true)}>
 En espera ({parkedSales.length})
 </Button>
 )}
        </div>

        {/* G3.1 Aviso de venta sin cobrar de más de 12 h: nunca se restaura en silencio */}
         {staleCart && staleCart.length > 0 && (
         <div role="status" className="flex flex-wrap items-center justify-between gap-2 border-b border-warn-300 bg-warn-50 px-6 py-2 text-small text-warn-900 dark:border-warn-800 dark:bg-warn-950 dark:text-warn-100">
         <span>
         Hay una venta sin cobrar de hace más de 12 horas ({staleCart.length} {staleCart.length === 1 ? 'producto' : 'productos'}).
         </span>
         <span className="flex gap-2">
         <Button
         size="sm"
         variant="outline"
         onClick={() => {
         usePosStore.getState().setCart(staleCart);
         setStaleCart(null);
         }}
         >
         Recuperar
         </Button>
         <Button size="sm" variant="ghost" onClick={() => setStaleCart(null)}>
         Descartar
         </Button>
         </span>
         </div>
         )}

         {/* G3.3 Recientes de la sesión (chips en flujo: nunca tapan el carrito) */}
 {!searchTerm && recent.length > 0 && (
 <div className="flex flex-wrap items-center gap-1.5 border-b border-line bg-surface-2/40 px-6 py-2">
 <span className="text-caption font-medium text-fg-subtle">Recientes</span>
 {recent.map((r) => (
 <button
 key={r.productId}
 type="button"
 onClick={() => {
 addItem({ productId: r.productId, name: r.name, barcode: r.barcode, price: r.price, stock: r.stock });
 searchRef.current?.focus();
 }}
 className="max-w-[220px] truncate rounded-md border border-line-strong bg-surface px-2.5 py-1 text-small text-fg-muted transition-colors hover:border-brand-strong hover:text-fg"
 title={`Agregar ${r.name}`}
 >
 + {r.name}
 </button>
 ))}
 </div>
 )}

 {/* Más vendidos */}
 {!searchTerm && popular.length > 0 && (
 <div className="flex flex-wrap items-center gap-1.5 border-b border-line bg-surface-2/40 px-6 py-2">
 <span className="text-caption font-medium text-fg-subtle">Más vendidos</span>
 {popular.map((r) => (
 <button
 key={`pop-${r.productId}`}
 type="button"
 onClick={() => {
 addItem({ productId: r.productId, name: r.name, barcode: r.barcode, price: r.price, stock: r.stock });
 searchRef.current?.focus();
 }}
 className="max-w-[220px] truncate rounded-md border border-line-strong bg-surface px-2.5 py-1 text-small text-fg-muted transition-colors hover:border-brand-strong hover:text-fg"
 title={`Agregar ${r.name}`}
 >
 {r.name}
 </button>
 ))}
 </div>
 )}

 {/* Cart Items */}
         <div className="min-h-0 flex-1 overflow-y-auto">
          {count === 0 ? (
            <EmptyState
             icon={ShoppingCart}
             title="Agrega productos al carrito"
             hint="Escanea un código de barras o usa el buscador de arriba."
             className="h-full"
             />
          ) : (
            <div className="mx-auto w-full max-w-3xl space-y-1.5 px-6 py-4">
              {cart.map((item) => (
                <div
                  key={item.productId}
 onClick={() => setSelectedPid(item.productId)}
                  className={`flex animate-fade-in cursor-pointer items-center gap-2 rounded-lg border border-line bg-surface/50 px-3 py-2 ${selectedPid === item.productId ? "ring-2 ring-brand" : ""}`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-fg">
                      {item.name}
                    </p>
                    <p className="text-xs text-fg-muted">
                      {formatCurrency(taxedPriceFor(item.price))} c/u
                      {item.quantity > item.stock && (
                       <span className="ml-1.5 font-medium text-warn-700">· sin stock ({Math.max(0, item.stock)}, pides {item.quantity})</span>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
 aria-label={`Quitar una unidad de ${item.name}`}
                      onClick={() => {
                        if (item.quantity <= 1) {
                          removeItem(item.productId);
                        } else {
                          updateQuantity(item.productId, item.quantity - 1);
                        }
                      }}
                      className="h-7 w-7 rounded-md bg-primary text-primary-foreground hover:bg-primary/90"
                    >
                      <Minus className="h-3 w-3" />
                    </Button>
                    {editingQty === item.productId ? (
                     <Input
                     type="number"
                     min={1}
                     autoFocus
                     value={qtyDraft}
                     onChange={(e) => setQtyDraft(e.target.value)}
                     onClick={(e) => e.stopPropagation()}
                     onBlur={() => commitQuantity(item)}
                     onKeyDown={(e) => {
                     if (e.key === 'Enter') {
                     e.preventDefault();
                     commitQuantity(item);
                     } else if (e.key === 'Escape') {
                     setEditingQty(null);
                     }
                     }}
                     aria-label={`Cantidad de ${item.name}`}
                     className="h-7 w-16 px-1 py-0 text-center text-small"
                     />
                     ) : (
                     <button
                     type="button"
                     title="Doble clic para escribir la cantidad"
                     aria-label={`Cantidad de ${item.name}: ${item.quantity}. Doble clic para editarla`}
                     onDoubleClick={(e) => {
                     e.stopPropagation();
                     setEditingQty(item.productId);
                     setQtyDraft(String(item.quantity));
                     }}
                     className="flex h-7 w-8 items-center justify-center rounded text-sm font-semibold text-fg hover:bg-line"
                     >
                     {item.quantity}
                     </button>
                     )}
                    <Button
                      variant="ghost"
                      size="icon"
 aria-label={`Agregar una unidad de ${item.name}`}
                      onClick={() => updateQuantity(item.productId, item.quantity + 1)}
                      className="h-7 w-7 rounded-md bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-40"
                    >
                      <Plus className="h-3 w-3" />
                    </Button>
                  </div>

                  <span className="w-20 text-right text-sm font-semibold text-fg">
                    {formatCurrency(item.price * item.quantity)}
                  </span>

                  <Button
                    variant="ghost"
                    size="icon"
 aria-label={`Quitar ${item.name} del carrito`}
                    onClick={() => removeItem(item.productId)}
                    className="h-7 w-7 shrink-0 text-danger-700 hover:bg-danger-900/50 hover:text-danger-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Bottom Section */}
        <div className="border-t border-line bg-surface-2/60 px-4 py-3 lg:px-6">
          <div className="mx-auto grid w-full max-w-5xl gap-4 lg:grid-cols-2">
            {/* Left column: customer + payment method */}
            <div className="space-y-3">
              {/* Customer loyalty section */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-fg-muted">Cliente (fidelidad)</label>
                {selectedCustomer ? (
                  <div className="flex items-center justify-between rounded-lg border border-brand-strong bg-brand/20 p-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-brand">{selectedCustomer.name}</p>
                      <p className="text-xs text-brand-strong">{selectedCustomer.tier} - {selectedCustomer.purchaseCount} visitas</p>
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => setSelectedCustomer(null)} className="h-7 text-xs text-fg-muted hover:text-danger-700">Quitar</Button>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <div className="flex gap-1">
                      <Input
 ref={customerInputRef}
                        placeholder="Buscar cliente por nombre o teléfono…"
                         value={customerSearch}
                         onChange={(e) => {
                         const value = e.target.value;
                         setCustomerSearch(value);
                         setCreatingCustomer(false);
                         if (value.trim().length < 2) {
                         setCustomerResults([]);
                         setSearchingCustomer(false);
                         }
                         }}
                         aria-label="Buscar cliente por nombre o teléfono"
                         className="h-8 text-small border-line-strong bg-surface text-fg"
                         />
                      <Button variant="outline" size="sm" onClick={handleFingerprintScan} disabled={scanningFingerprint} className="h-8 border-line-strong text-fg-muted" title="Escanear huella (F5)">
                        <Fingerprint className={`h-4 w-4 ${scanningFingerprint ? 'animate-pulse text-brand' : ''}`} />
                      </Button>
                    </div>
                    {searchingCustomer && customerSearch.length >= 2 && (
                      <div className="px-3 py-1.5 text-xs text-fg-subtle">Buscando...</div>
                    )}
                    {customerResults.length > 0 && customerSearch.length >= 2 && (
                     <div className="max-h-28 overflow-y-auto rounded-lg border border-line bg-surface">
                     {customerResults.map((c) => (
                     <div key={c.id} onClick={() => { setSelectedCustomer(c); setCustomerSearch(''); setCustomerResults([]); }} className="cursor-pointer px-3 py-1.5 text-xs text-fg-muted hover:bg-line">
                     {c.name} <Badge className="ml-1 text-caption">{c.tier || 'bronce'}</Badge>
                     </div>
                     ))}
                     </div>
                     )}
                     {customerSearch.trim().length >= 2 && !searchingCustomer && customerResults.length === 0 && !creatingCustomer && (
                     <div className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-line-strong bg-surface px-3 py-1.5 text-small text-fg-muted">
                     <span>Cliente no encontrado — ¿crear?</span>
                     <Button
                     variant="link"
                     size="sm"
                     className="h-auto p-0 text-small"
                     onClick={() => {
                     const q = customerSearch.trim();
                     const isPhone = /^[+]?[\d\s-]{7,}$/.test(q);
                     setCreatingCustomer(true);
                     setNewCustomerName(isPhone ? '' : q);
                     setNewCustomerPhone(isPhone ? q : '');
                     }}
                     >
                     Crear cliente
                     </Button>
                     </div>
                     )}
                     {creatingCustomer && (
                     <div className="space-y-1.5 rounded-lg border border-line bg-surface p-2">
                     <Input
                     placeholder="Nombre"
                     value={newCustomerName}
                     onChange={(e) => setNewCustomerName(e.target.value)}
                     className="h-8 bg-surface text-small"
                     aria-label="Nombre del cliente nuevo"
                     />
                     <Input
                     placeholder="Teléfono"
                     value={newCustomerPhone}
                     onChange={(e) => setNewCustomerPhone(e.target.value)}
                     className="h-8 bg-surface text-small"
                     aria-label="Teléfono del cliente nuevo"
                     />
                     <div className="flex justify-end gap-1">
                     <Button
                     variant="ghost"
                     size="sm"
                     className="h-7 text-small"
                     onClick={() => setCreatingCustomer(false)}
                     >
                     Cancelar
                     </Button>
                     <Button
                     size="sm"
                     className="h-7 text-small"
                     disabled={savingCustomer || !newCustomerName.trim()}
                     onClick={async () => {
                     setSavingCustomer(true);
                     try {
                     const res = await fetch('/api/customers', {
                     method: 'POST',
                     headers: { 'Content-Type': 'application/json' },
                     body: JSON.stringify({ name: newCustomerName.trim(), phone: newCustomerPhone.trim() }),
                     });
                     const data = await res.json();
                     if (!res.ok) throw new Error(data.error || 'No se pudo crear el cliente');
                     setSelectedCustomer({ id: data.customer.id, name: data.customer.name, tier: data.customer.tier || 'bronce', purchaseCount: data.customer.purchaseCount || 0 });
                     toast.success('Cliente creado');
                     setCreatingCustomer(false);
                     setCustomerSearch('');
                     setCustomerResults([]);
                     } catch (err) {
                     toast.error(err instanceof Error ? err.message : 'No se pudo crear el cliente');
                     } finally {
                     setSavingCustomer(false);
                     }
                     }}
                     >
                     {savingCustomer ? 'Guardando…' : 'Guardar cliente'}
                     </Button>
                     </div>
                     </div>
                     )}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-fg-muted">
                  Método de pago
                </label>
                <Select
                  value={selectedPaymentMethodId}
                  onValueChange={setSelectedPaymentMethodId}
                >
                  <SelectTrigger className="w-full border-line-strong bg-surface text-fg">
                    <SelectValue placeholder="Seleccionar método" />
                  </SelectTrigger>
                  <SelectContent>
                    {paymentMethods.map((pm) => (
                      <SelectItem key={pm.id} value={String(pm.id)}>
                        {pm.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                  </Select>
                  </div>

                  <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-fg-muted">Cupón (opcional)</label>
                  <Input
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                  placeholder="CÓDIGO"
                  className="border-line-strong bg-surface text-fg"
                  />
                  <p className="text-caption text-fg-subtle">Los descuentos por regla los aplica el servidor al cobrar.</p>
                  </div>
                  </div>

            {/* Right column: totals + charge button */}
            <div className="flex flex-col justify-between gap-2">
              <div>
                <div className="flex items-center justify-between border-b border-dashed border-line py-1.5">
 <span className="text-sm text-fg-muted">Subtotal</span>
 <span className="font-mono text-title font-medium tabular-nums text-fg">
 {formatCurrency(taxedTotal)}
 </span>
 </div>

 {activeTaxRules.length > 0 && (
 <div className="space-y-0.5 py-0.5">
 {activeTaxRules.map((rule) => (
 <div key={rule.id} className="flex items-center justify-between">
 <span className="flex min-w-0 items-center gap-1 text-xs text-warn-700 dark:text-warn-700">
       <Percent className="h-3 w-3 shrink-0" />
       <span className="truncate">{rule.name || `Impuesto ${rule.id}`} ({rule.percentage}%)</span>
     </span>
   </div>
 ))}
 <p className="text-right text-xs text-warn-700 dark:text-warn-700">Redondeado al entero</p>
 {taxPreview.taxedTotal !== taxPreview.baseTotal && (
 <div className="flex items-center justify-between text-xs text-fg-subtle">
 <span>Impuestos en esta venta</span>
 <span>{formatCurrency(Math.round((taxPreview.taxedTotal - taxPreview.baseTotal) * 100) / 100)}</span>
 </div>
 )}
 </div>
 )}

                {loyaltyDiscount > 0 && (
                  <div className="flex items-center justify-between py-0.5">
                    <span className="text-xs text-brand flex items-center gap-1">
                      <Percent className="h-3 w-3" /> Descuento fidelidad
                    </span>
                    <span className="text-sm font-semibold text-brand">
                      -{formatCurrency(loyaltyDiscount)}
                    </span>
                  </div>
                )}

                <Separator className="my-1.5" />

                <div className="flex items-center justify-between border-t border-dashed border-line py-2">
 <span className="text-base font-semibold text-fg">Total</span>
 <span className="font-mono text-figure font-semibold tabular-nums text-brand-strong">
 {formatCurrency(finalTotal)}
 </span>
 </div>
              </div>

              <div>
                <Button
                 size="lg"
                 disabled={count === 0}
                 title={count === 0 ? 'Agrega productos para cobrar' : 'Cobrar (F3)'}
                 onClick={() => { void tryOpenCheckout(); }}
 className="w-full bg-primary py-6 text-lg font-semibold text-primary-foreground hover:bg-primary/90"
                 >
                 Cobrar {formatCurrency(finalTotal)}
                 </Button>
                 {count === 0 ? (
                 <p className="mt-1.5 text-center text-caption text-fg-subtle">
                 Agrega productos para cobrar
                 </p>
                 ) : (
                 <p className="mt-1.5 text-center text-caption text-fg-subtle">
                 <Kbd>F2</Kbd> escanear · <Kbd>F3</Kbd> cobrar
                 </p>
                 )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Checkout Dialog */}
      <Dialog open={checkoutOpen} onOpenChange={setCheckoutOpen}>
        <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-md">
          <DialogHeader className="shrink-0">
            <DialogTitle className="flex items-center gap-2 text-fg">
               Confirmar Venta
            </DialogTitle>
            <DialogDescription>
              Revisa los detalles antes de cobrar
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
            {selectedCustomer && (
              <div className="rounded-lg border border-brand-strong bg-brand/20 p-3">
                <div className="flex items-center gap-2 text-sm text-brand">
                  <User className="h-4 w-4" />
                  <span className="font-medium">{selectedCustomer.name}</span>
                  <Badge className="text-caption">{selectedCustomer.tier}</Badge>
                </div>
                {loyaltyDiscount > 0 && (
                  <p className="mt-1 text-xs text-brand">
                    Descuento aplicado: {formatCurrency(loyaltyDiscount)}
                  </p>
                )}
              </div>
            )}

            {isCashMethod && (
              <div className="rounded-lg bg-surface-2/50 p-4">
                <h4 className="mb-2 text-xs font-semibold text-fg-subtle">
                  Efectivo recibido
                </h4>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setCashReceived(finalTotal)}
                    className={cn(
                      'border-line-strong bg-surface text-xs text-fg hover:bg-line',
                      cashReceived === finalTotal && 'border-brand bg-brand/15 text-brand-strong'
                    )}
                  >
                    Exacto
                  </Button>
                  {[20, 50, 100, 200, 500, 1000].map((bill) => (
                    <Button
                      key={bill}
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setCashReceived(bill)}
                      className={cn(
                        'border-line-strong bg-surface text-xs font-semibold text-fg hover:bg-line',
                        cashReceived === bill && 'border-brand bg-brand/15 text-brand-strong'
                      )}
                    >
                      ${bill}
                    </Button>
                  ))}
                </div>
                <Input
 ref={cashInputRef}
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="Otro monto..."
                  value={cashReceived ?? ''}
 onKeyDown={(e) => { if (e.key === 'Enter' && hasEnoughCash && !checkingOut) { e.preventDefault(); void handleCheckout(); } }}
                  onChange={(e) => {
                    const v = e.target.value;
                    setCashReceived(v === '' ? null : Math.max(0, Number(v)));
                  }}
                  className="mt-2 h-9 border-line-strong bg-surface text-fg"
                />
                <div className="mt-3 flex items-center justify-between rounded-md bg-canvas/60 px-3 py-2">
                  <span className="text-sm text-fg-muted">Cambio</span>
                  <span
                    className={cn(
                      'text-2xl font-semibold tabular-nums',
                      cashReceived !== null && cashReceived < finalTotal
                        ? 'text-danger-700'
                        : 'text-brand'
                    )}
                  >
                    {cashReceived === null
                      ? '—'
                      : cashReceived < finalTotal
                        ? `Faltan ${formatCurrency(Math.round((finalTotal - cashReceived) * 100) / 100)}`
                        : formatCurrency(change ?? 0)}
                  </span>
                </div>
              </div>
            )}

            <div className="rounded-lg bg-surface-2/50 p-4">
              <div className="flex justify-between text-sm">
                <span className="text-fg-muted">Artículos</span>
                <span className="text-fg font-medium">
                  {count} {count === 1 ? 'producto' : 'productos'}
                </span>
              </div>
              <Separator className="my-2" />
              <div className="flex justify-between text-sm">
                <span className="text-fg-muted">Método de pago</span>
                <span className="text-fg font-medium">
                  {paymentMethods.find(
                    (pm) => String(pm.id) === selectedPaymentMethodId
                  )?.name || '—'}
                </span>
              </div>
              <Separator className="my-2" />
              <div className="flex justify-between text-base font-semibold">
                <span className="text-fg-muted">Total</span>
                <span className="text-brand">
                  {loyaltyDiscount > 0 ? (
                    <><span className="text-xs text-fg-subtle line-through mr-2">{formatCurrency(taxedTotal)}</span> {formatCurrency(finalTotal)}</>
                  ) : (
                    formatCurrency(taxedTotal)
                  )}
                </span>
              </div>
            </div>

            <div>
              <h4 className="mb-2 text-xs font-semibold text-fg-subtle">
                Productos
              </h4>
              <div className="max-h-40 space-y-1 overflow-y-auto">
                {cart.map((item) => (
                  <div
                    key={item.productId}
                    className="flex items-center justify-between rounded-md bg-surface-2/30 px-3 py-1.5 text-sm"
                  >
                    <span className="truncate text-fg">
                      {item.name}
                      <span className="ml-1.5 text-xs text-fg-subtle">
                        x{item.quantity}
                      </span>
                    </span>
                    <span className="ml-2 shrink-0 text-fg">
                    {formatCurrency(taxedPriceFor(item.price) * item.quantity)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0 shrink-0">
            <DialogClose asChild>
              <Button variant="secondary" disabled={checkingOut}>
                Cancelar
              </Button>
            </DialogClose>
            <Button
              onClick={handleCheckout}
              disabled={checkingOut || (isCashMethod && !hasEnoughCash)}
              className="bg-primary hover:bg-primary/90"
            >
              {checkingOut ? (
                <span className="flex items-center gap-2">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  Cobrando...
                </span>
              ) : (
                ' Cobrar'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Camera barcode scanner */}
      <BarcodeScanner
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        onDetected={handleScan}
      />

      {/* Ticket dialog */}
      <Dialog open={receiptOpen} onOpenChange={setReceiptOpen}>
        <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-sm">
          <DialogHeader className="shrink-0">
            <DialogTitle className="flex items-center gap-2 text-fg">
              <Printer className="h-4 w-4" />
              Ticket de venta
            </DialogTitle>
            <DialogDescription>
              Venta registrada correctamente
            </DialogDescription>
          </DialogHeader>
          {lastSale && (
            <div className="min-h-0 overflow-y-auto">
              <TicketReceipt sale={lastSale} />
            </div>
          )}
          <DialogFooter className="shrink-0 gap-2 sm:gap-0">
            <DialogClose asChild>
              <Button variant="secondary">Cerrar</Button>
            </DialogClose>
            <Button
              variant="outline"
              onClick={() => lastSale && handleSaveTicket(lastSale, 'txt')}
              className="border-line-strong text-fg-muted"
              title="Descarga el ticket como texto plano (.txt) para imprimir en la impresora de tickets"
            >
              <FileDown className="mr-2 h-4 w-4" />
              Guardar .txt
            </Button>
            <Button onClick={() => lastSale && handlePrintSale(lastSale)} className="bg-primary hover:bg-primary/90">
              <Printer className="mr-2 h-4 w-4" />
              {printingTicket ? 'Imprimiendo...' : 'Imprimir'}
            </Button>
          </DialogFooter>
        </DialogContent>
      <Dialog open={parkedOpen} onOpenChange={setParkedOpen}>
        <DialogContent className="w-[min(96vw,520px)] max-w-none">
          <DialogHeader>
            <DialogTitle>Ventas en espera</DialogTitle>
            <DialogDescription>Retoma o descarta una venta guardada en este equipo.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {parkedSales.length === 0 ? (
              <p className="py-4 text-center text-small text-fg-muted">No hay ventas en espera.</p>
            ) : parkedSales.map((sale) => (
 <div key={sale.id} className="flex min-w-0 items-start justify-between gap-2 overflow-hidden rounded-lg border border-line bg-surface-2 p-3">
 <div className="min-w-0 flex-1 overflow-hidden">
 <p className="break-words text-sm font-medium text-fg line-clamp-2 [overflow-wrap:anywhere]" title={sale.items.map((it) => it.name).join(', ')}>
 {sale.items[0]?.name || 'Venta'}{sale.items.length > 1 ? ` +${sale.items.length - 1}` : ''}
 </p>
 <p className="text-caption text-fg-subtle">
 {new Date(sale.createdAt).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}
 </p>
 </div>
 <div className="flex shrink-0 gap-1">
                  <Button size="sm" onClick={() => {
                    persistParked(parkedSales.filter((x) => x.id !== sale.id));
                    usePosStore.getState().setCart(sale.items);
                    setParkedOpen(false);
                    toast.success('Venta retomada');
                  }}>Retomar</Button>
                  <Button size="sm" variant="ghost" onClick={() => persistParked(parkedSales.filter((x) => x.id !== sale.id))}>Descartar</Button>
                </div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
      </Dialog>
    </div>
  );
}

function TicketReceipt({ sale }: { sale: SaleTicket }) {
  const date = sale.createdAt
    ? new Date(sale.createdAt).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })
    : new Date().toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });
  return (
    <div className="rounded-lg bg-surface-2/50 p-4 text-sm">
      <div className="mb-3 text-center">
        <p className="font-semibold text-fg">TICKET DE VENTA</p>
        <p className="text-xs text-fg-subtle">Venta #{sale.id}</p>
        <p className="text-xs text-fg-subtle">{date}</p>
      </div>
      <div className="space-y-1.5">
        {sale.items.map((item, i) => (
          <div key={i} className="flex items-start justify-between gap-2 text-fg">
            <span className="flex-1">
              <span className="block truncate">{item.product.name}</span>
              <span className="text-xs text-fg-subtle">
                {item.quantity} x {formatCurrency(item.price)}
              </span>
            </span>
            <span className="shrink-0">{formatCurrency(item.price * item.quantity)}</span>
          </div>
        ))}
      </div>
      {sale.taxAmount && sale.taxAmount > 0 && (
        <p className="mt-1 text-caption text-fg-subtle">
          Precios con impuesto incluido
        </p>
      )}
      <div className="mt-3 space-y-1 border-t border-line pt-2 text-fg-muted">
        {sale.taxBase !== undefined && sale.taxAmount !== undefined && sale.taxAmount > 0 && (
          <>
            <div className="flex justify-between gap-2">
              <span className="min-w-0 truncate">Subtotal (sin impuesto)</span>
              <span className="shrink-0">{formatCurrency(sale.taxBase)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="min-w-0 truncate">Impuesto (+{sale.taxPercentage || 0}%)</span>
              <span className="shrink-0">{formatCurrency(sale.taxAmount)}</span>
            </div>
          </>
        )}
        {sale.discountTotal > 0 && (
          <div className="flex justify-between gap-2">
            <span className="min-w-0 truncate">Descuento</span>
            <span className="shrink-0">-{formatCurrency(sale.discountTotal)}</span>
          </div>
        )}
        {sale.cashReceived != null && sale.change != null && (
          <>
            <div className="flex justify-between gap-2">
              <span className="min-w-0 truncate">Efectivo recibido</span>
              <span className="shrink-0">{formatCurrency(sale.cashReceived)}</span>
            </div>
            <div className="flex justify-between gap-2 text-base font-semibold text-brand">
              <span className="min-w-0 truncate">Cambio</span>
              <span className="shrink-0">{formatCurrency(sale.change)}</span>
            </div>
          </>
        )}
        <div className="flex justify-between gap-2 text-base font-semibold text-brand">
          <span className="min-w-0 truncate">Total</span>
          <span className="shrink-0">{formatCurrency(sale.total)}</span>
        </div>
        <div className="flex justify-between gap-2 text-xs text-fg-subtle">
          <span className="min-w-0 truncate">Método de pago</span>
          <span className="min-w-0 truncate text-right">{sale.paymentMethod?.name || '—'}</span>
        </div>
        {sale.user?.name && (
          <div className="flex justify-between gap-2 text-xs text-fg-subtle">
            <span className="min-w-0 truncate">Cajero</span>
            <span className="min-w-0 truncate text-right">{sale.user.name}</span>
          </div>
        )}
      </div>
    </div>
  );
}

// Genera el ticket como TEXTO PLANO para impresoras de tickets (58mm/80mm).
// Estas impresoras suelen usar driver "Generic / Text Only" que solo imprime
// texto; no soportan imagenes ni HTML.
// Ancho en caracteres por linea: 32 = 58mm estandar, 42/48 = 80mm.
function buildPlainTextTicket(sale: SaleTicket, width = 32): string {
  const W = Math.max(24, Math.min(48, width));
  const line = (char: string) => char.repeat(W);
  const leftRight = (l: string, r: string) => {
    const rtrunc = r.slice(0, Math.max(8, Math.floor(W * 0.4)));
    const ltrunc = l.slice(0, Math.max(8, W - rtrunc.length - 2));
    const pad = Math.max(1, W - ltrunc.length - rtrunc.length);
    return ltrunc + ' '.repeat(pad) + rtrunc;
  };
  const center = (s: string) => {
    const t = s.slice(0, W);
    const pad = Math.max(0, Math.floor((W - t.length) / 2));
    return ' '.repeat(pad) + t;
  };

  const date = sale.createdAt
    ? new Date(sale.createdAt).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })
    : new Date().toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });

  const currency = (n: number) => formatCurrency(n);

  const out: string[] = [];
  out.push(center('TICKET DE VENTA'));
  out.push(center('Venta #' + sale.id));
  out.push(center(date));
  out.push(line('='));
  out.push(leftRight('Artículo', 'Importe'));
  out.push(line('-'));

  for (const item of sale.items) {
    out.push(item.product.name.slice(0, W));
    out.push(leftRight(`  ${item.quantity} x ${currency(item.price)}`, currency(item.price * item.quantity)));
  }

  out.push(line('='));

  if (sale.taxBase !== undefined && sale.taxAmount !== undefined && sale.taxAmount > 0) {
    out.push(leftRight('Subtotal (sin impuesto)', currency(sale.taxBase)));
    if (sale.taxesApplied && sale.taxesApplied.length > 0) { for (const t of sale.taxesApplied) out.push(leftRight(`${t.name} (+${t.percentage}%)`, currency(t.amount))); } else { out.push(leftRight(`Impuesto (+${sale.taxPercentage || 0}%)`, currency(sale.taxAmount))); }
  }
  if (sale.discountTotal > 0) {
    out.push(leftRight('Descuento', '-' + currency(sale.discountTotal)));
  }
  if (sale.cashReceived != null && sale.change != null) {
    out.push(leftRight('Efectivo recibido', currency(sale.cashReceived)));
    out.push(leftRight('Cambio', currency(sale.change)));
  }
  out.push(leftRight('TOTAL', currency(sale.total)));
  out.push(line('-'));
  out.push(leftRight('Método de pago', sale.paymentMethod?.name || '—'));
  if (sale.user?.name) out.push(leftRight('Cajero', sale.user.name));
  out.push('');
  out.push(center('¡Gracias por su compra!'));
  out.push('');
  return out.join('\n');
}

// Convierte el ticket de texto plano en un HTML de ancho fijo (80mm) listo
// para imprimir desde el navegador.
function buildTicketHtml(sale: SaleTicket, text: string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const lines = text.split('\n').map((l) => `<div>${esc(l)}</div>`).join('');
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>Ticket #${sale.id}</title>
<style>
  @page { size: 80mm auto; margin: 4mm; }
  * { box-sizing: border-box; }
  body {
    font-family: 'Courier New', Courier, monospace;
    font-size: 12px;
    color: ${TICKET.ink};
    width: 72mm;
    margin: 0 auto;
    white-space: pre-wrap;
    word-break: break-all;
  }
</style>
</head>
<body>${lines}</body>
</html>`;
}

// Imprime el ticket en un iframe oculto: funciona en el navegador y en Electron
// sin necesidad de ocultar el resto de la pagina con CSS de impresion.
function printTicketHtml(sale: SaleTicket) {
  const date = sale.createdAt
    ? new Date(sale.createdAt).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })
    : new Date().toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });
  const currency = (n: number) => formatCurrency(n);

  const itemsHtml = sale.items
    .map(
      (item) => `
        <div class="t-row">
          <div class="t-name">${escapeHtml(item.product.name)}</div>
          <div class="t-sub">${item.quantity} x ${currency(item.price)}</div>
          <div class="t-amt">${currency(item.price * item.quantity)}</div>
        </div>`
    )
    .join('');

  let totalsHtml = '';
  if (sale.taxBase !== undefined && sale.taxAmount !== undefined && sale.taxAmount > 0) {
    totalsHtml += `
      <div class="t-row"><span>Subtotal (sin impuesto)</span><span>${currency(sale.taxBase)}</span></div>
      ${(sale.taxesApplied && sale.taxesApplied.length > 0 ? sale.taxesApplied : [{ name: `Impuesto (+${sale.taxPercentage || 0}%)`, percentage: sale.taxPercentage || 0, amount: sale.taxAmount || 0 }]).map((t) => `<div class="t-row"><span>${escapeHtml(t.name)} (+${t.percentage}%)</span><span>${currency(t.amount)}</span></div>`).join("")}`;
  }
  if (sale.discountTotal > 0) {
    totalsHtml += `<div class="t-row"><span>Descuento</span><span>-${currency(sale.discountTotal)}</span></div>`;
  }
  if (sale.cashReceived != null && sale.change != null) {
    totalsHtml += `
      <div class="t-row"><span>Efectivo recibido</span><span>${currency(sale.cashReceived)}</span></div>
      <div class="t-row t-big"><span>Cambio</span><span>${currency(sale.change)}</span></div>`;
  }

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>Ticket #${sale.id}</title>
<style>
  @page { size: 80mm auto; margin: 5mm; }
  * { box-sizing: border-box; }
  body {
    font-family: 'Courier New', Courier, monospace;
    font-size: 12px;
    color: ${TICKET.ink};
    width: 70mm;
    margin: 0 auto;
  }
  .t-head { text-align: center; margin-bottom: 8px; }
  .t-head .t-title { font-weight: bold; font-size: 14px; }
  .t-head div { line-height: 1.4; }
  .t-sep { border-top: 1px dashed ${TICKET.ink}; margin: 6px 0; }
  .t-row { display: flex; justify-content: space-between; gap: 8px; line-height: 1.5; }
  .t-row span:last-child { white-space: nowrap; }
  .t-name { font-weight: bold; }
  .t-sub { font-size: 11px; }
  .t-amt { text-align: right; }
  .t-big { font-weight: bold; font-size: 14px; margin-top: 4px; }
</style>
</head>
<body>
  <div class="t-head">
    <div class="t-title">TICKET DE VENTA</div>
    <div>Venta #${sale.id}</div>
    <div>${escapeHtml(date)}</div>
  </div>
  <div class="t-sep"></div>
  ${itemsHtml}
  <div class="t-sep"></div>
  ${totalsHtml}
  <div class="t-row t-big"><span>Total</span><span>${currency(sale.total)}</span></div>
  <div class="t-sep"></div>
  <div class="t-row"><span>Metodo de pago</span><span>${escapeHtml(sale.paymentMethod?.name || '—')}</span></div>
  ${sale.user?.name ? `<div class="t-row"><span>Cajero</span><span>${escapeHtml(sale.user.name)}</span></div>` : ''}
  <div class="t-sep"></div>
  <div class="t-head">¡Gracias por su compra!</div>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  document.body.appendChild(iframe);

  const cleanup = () => setTimeout(() => iframe.remove(), 2000);

  const doc = iframe.contentDocument;
  if (!doc) {
    window.print();
    cleanup();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();

  // Espera a que el iframe renderice el HTML antes de imprimir
  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      window.print();
    }
    cleanup();
  }, 150);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
