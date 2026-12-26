import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

export interface CartItem {
  productId: number;
  name: string;
  barcode: string;
  quantity: number;
  price: number;
  stock: number;
}

interface PosStore {
  cart: CartItem[];
  /** Marca de tiempo del último cambio en el carrito (para caducarlo a las 12 h). */
  savedAt: number | null;
  isOpen: boolean;
  setOpen: (open: boolean) => void;
  addItem: (item: Omit<CartItem, 'quantity'>) => void;
  removeItem: (productId: number) => void;
  updateQuantity: (productId: number, quantity: number) => void;
  clearCart: () => void;
  setCart: (items: CartItem[]) => void;
  // Computed
  subtotal: () => number;
  total: () => number;
  itemCount: () => number;
}

/** Un carrito abandonado más viejo que esto no se restaura en silencio (G3.1). */
export const CART_TTL_MS = 12 * 60 * 60 * 1000;

// La clave de almacenamiento es por usuario: `pos-cart-<userId>`.
// El id se conoce después del login, por eso el storage lo resuelve en cada
// lectura/escritura y la página llama a `rehydrate()` cuando ya hay sesión.
let activeUserId: string | null = null;

export function setCartUser(userId: string | null): void {
  activeUserId = userId ? String(userId) : null;
}

export function cartStorageKey(userId: string | null = activeUserId): string | null {
  return userId ? `pos-cart-${userId}` : null;
}

export function removeStoredCart(userId: string | null = activeUserId): void {
  const key = cartStorageKey(userId);
  if (!key || typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // almacenamiento no disponible (modo privado): no es un error de la venta
  }
}

const perUserStorage = createJSONStorage(() => ({
  getItem: (_name: string) => {
    if (typeof window === 'undefined') return null;
    const key = cartStorageKey();
    return key ? window.localStorage.getItem(key) : null;
  },
  setItem: (_name: string, value: string) => {
    if (typeof window === 'undefined') return;
    const key = cartStorageKey();
    if (!key) return;
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // sin espacio o modo privado: la venta sigue funcionando en memoria
    }
  },
  removeItem: (_name: string) => {
    removeStoredCart();
  },
}));

export const usePosStore = create<PosStore>()(
  persist(
    (set, get) => ({
      cart: [],
      savedAt: null,
      isOpen: false,
      setOpen: (open) => set({ isOpen: open }),
      addItem: (item) => {
        const existing = get().cart.find(i => i.productId === item.productId);
        if (existing) {
          set({
            cart: get().cart.map(i =>
              i.productId === item.productId
                ? { ...i, quantity: i.quantity + 1, stock: Math.max(i.stock, item.stock) }
                : i
            ),
            savedAt: Date.now(),
          });
        } else {
          set({ cart: [...get().cart, { ...item, quantity: 1 }], savedAt: Date.now() });
        }
      },
      removeItem: (productId) =>
        set({
          cart: get().cart.filter(i => i.productId !== productId),
          savedAt: Date.now(),
        }),
      updateQuantity: (productId, quantity) =>
        set({
          cart: get().cart.map(i =>
            i.productId === productId ? { ...i, quantity: Math.max(1, Math.floor(quantity)) /* FEAT-03: se permite superar el stock en el carrito; el cobro se bloquea hasta que haya existencias */ } : i
          ),
          savedAt: Date.now(),
        }),
      clearCart: () => set({ cart: [], savedAt: null }),
      setCart: (items) => set({ cart: items, savedAt: items.length ? Date.now() : null }),
      subtotal: () => get().cart.reduce((sum, i) => sum + i.price * i.quantity, 0),
      total: () => get().cart.reduce((sum, i) => sum + i.price * i.quantity, 0),
      itemCount: () => get().cart.reduce((sum, i) => sum + i.quantity, 0),
    }),
    {
      name: 'pos-cart',
      version: 1,
      storage: perUserStorage,
      // La hidratación se dispara desde la página cuando ya se conoce el
      // usuario; así nunca se carga el carrito de otra sesión ni en SSR.
      skipHydration: true,
      partialize: (state) => ({ cart: state.cart, savedAt: state.savedAt }),
    }
  )
);
