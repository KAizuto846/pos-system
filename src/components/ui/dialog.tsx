"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

const Dialog = DialogPrimitive.Root;

const DialogTrigger = DialogPrimitive.Trigger;

const DialogClose = DialogPrimitive.Close;

const DialogPortal = DialogPrimitive.Portal;

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className
    )}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

type DialogContentProps = React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
 /** Permite mover el diálogo arrastrando su cabecera (con data-dialog-drag). */
 resizable?: boolean;
 /** Clave para recordar tamaño en localStorage (opcional). */
 storageKey?: string;
};

function clampDialogSize(w: number, h: number): { w: number; h: number } {
  const maxW = typeof window !== "undefined" ? Math.max(320, window.innerWidth - 16) : w;
  const maxH = typeof window !== "undefined" ? Math.max(260, window.innerHeight - 16) : h;
  return { w: Math.min(Math.max(320, w), maxW), h: Math.min(Math.max(260, h), maxH) };
}

function readSavedSize(key: string | undefined): { w: number; h: number } | null {
  if (!key || typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`pos.dialog.${key}`);
    if (!raw) return null;
    const v = JSON.parse(raw) as { w?: number; h?: number };
    if (typeof v.w === "number" && typeof v.h === "number" && v.w > 0 && v.h > 0) {
      // FEAT-03: un tamano guardado en una pantalla mas grande se ajusta a la
      // pantalla actual (nunca se sale del area de trabajo).
      return clampDialogSize(v.w, v.h);
    }
  } catch {
    // localStorage no disponible
  }
  return null;
}

const EDGE = 8; // margen minimo con el borde de la pantalla

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(({ className, children, resizable, storageKey, style, ...props }, ref) => {
  const innerRef = React.useRef<React.ElementRef<typeof DialogPrimitive.Content> | null>(null);
  React.useImperativeHandle(ref, () => innerRef.current as React.ElementRef<typeof DialogPrimitive.Content>);

  const [pos, setPos] = React.useState({ x: 0, y: 0 });
  const [size, setSize] = React.useState<{ w: number; h: number } | null>(() => readSavedSize(storageKey));
  const dragState = React.useRef<{ startX: number; startY: number; baseX: number; baseY: number; minDx: number; maxDx: number; minDy: number; maxDy: number } | null>(null);
  const resizeState = React.useRef<{ startX: number; startY: number; baseW: number; baseH: number } | null>(null);
  const sizeRef = React.useRef(size);
  sizeRef.current = size;

  // Mantiene la ventana centrada respecto a la pantalla y dentro del area de
  // trabajo: al abrir y al cambiar el tamano de la ventana se recorta el
  // tamano guardado y se empuja la posicion si quedara fuera.
  const keepInsideViewport = React.useCallback(() => {
    if (!resizable || typeof window === "undefined") return;
    setSize((prev) => (prev ? clampDialogSize(prev.w, prev.h) : prev));
    const el = innerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    let dx = 0;
    let dy = 0;
    if (rect.left < EDGE) dx = EDGE - rect.left;
    if (rect.right > window.innerWidth - EDGE) dx = window.innerWidth - EDGE - rect.right;
    if (rect.top < EDGE) dy = EDGE - rect.top;
    if (rect.bottom > window.innerHeight - EDGE) dy = window.innerHeight - EDGE - rect.bottom;
    if (dx !== 0 || dy !== 0) {
      setPos((prev) => ({ x: prev.x + dx, y: prev.y + dy }));
    }
  }, [resizable]);

  React.useEffect(() => {
    if (!resizable) return;
    // En el primer frame ya se puede medir el dialogo montado.
    const t = window.setTimeout(keepInsideViewport, 0);
    window.addEventListener("resize", keepInsideViewport);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("resize", keepInsideViewport);
    };
  }, [resizable, keepInsideViewport]);

  // Arrastrar: solo si el puntero baja dentro de [data-dialog-drag] (cabecera).
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!resizable) return;
    const target = e.target as HTMLElement | null;
    if (!target || !target.closest("[data-dialog-drag]")) return;
    if (target.closest("button, input, textarea, select, a, [role='button'], [data-no-drag]")) return;
    if (e.button !== 0) return;
    const el = innerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    dragState.current = {
      startX: e.clientX,
      startY: e.clientY,
      baseX: pos.x,
      baseY: pos.y,
      // Limites para que ninguna parte salga de la pantalla.
      minDx: EDGE - rect.left,
      maxDx: Math.max(EDGE - rect.left, window.innerWidth - EDGE - rect.right),
      minDy: EDGE - rect.top,
      maxDy: Math.max(EDGE - rect.top, window.innerHeight - EDGE - rect.bottom),
    };
    (e.currentTarget as HTMLDivElement).setPointerCapture?.(e.pointerId);
    e.preventDefault();
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragState.current) {
      const d = dragState.current;
      const rawX = e.clientX - d.startX;
      const rawY = e.clientY - d.startY;
      const dx = Math.min(Math.max(rawX, d.minDx), d.maxDx);
      const dy = Math.min(Math.max(rawY, d.minDy), d.maxDy);
      setPos({ x: d.baseX + dx, y: d.baseY + dy });
    } else if (resizeState.current) {
      const r = resizeState.current;
      const c = clampDialogSize(r.baseW + (e.clientX - r.startX), r.baseH + (e.clientY - r.startY));
      setSize({ w: Math.max(360, c.w), h: Math.max(300, c.h) });
    }
  };
  const endPointer = () => {
    if (dragState.current) dragState.current = null;
    if (resizeState.current) {
      resizeState.current = null;
      const cur = sizeRef.current;
      if (storageKey && cur) {
        try {
          window.localStorage.setItem(`pos.dialog.${storageKey}`, JSON.stringify(clampDialogSize(cur.w, cur.h)));
        } catch {
          // sin almacenamiento
        }
      }
    }
  };
  const startResize = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!resizable || !innerRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = innerRef.current.getBoundingClientRect();
    resizeState.current = { startX: e.clientX, startY: e.clientY, baseW: rect.width, baseH: rect.height };
    (e.currentTarget as HTMLButtonElement).setPointerCapture?.(e.pointerId);
  };

  const mergedStyle: React.CSSProperties = resizable
 ? {
         width: size ? `${size.w}px` : undefined,
         height: size ? `${size.h}px` : undefined,
         maxWidth: size ? "none" : "calc(100vw - 16px)",
         maxHeight: size ? "none" : "calc(100dvh - 16px)",
         // Tailwind v4 implementa translate-x/y con la propiedad CSS `translate`;
         // las ventanas redimensionables NO usan esas clases: se centran aqui
         // con transform unico (si no, se desplazan el doble y se ven descentradas).
         left: "50%",
         top: "50%",
         right: "auto",
         bottom: "auto",
         transform: `translate(-50%, -50%) translate(${pos.x}px, ${pos.y}px)`,
         ...style,
       }
     : { ...style };

 return (
 <DialogPortal>
 <DialogOverlay />
 <DialogPrimitive.Content
 ref={innerRef}
 onPointerDown={onPointerDown}
 onPointerMove={onPointerMove}
 onPointerUp={endPointer}
 onPointerCancel={endPointer}
 style={mergedStyle}
 className={cn(
         "fixed left-[50%] top-[50%] z-50 grid w-full gap-4 rounded-xl border border-line bg-surface p-5 shadow-float duration-200 sm:p-6",
         resizable
           ? "max-w-none resize-none overflow-hidden"
           : "max-w-[calc(100vw-1.5rem)] translate-x-[-50%] translate-y-[-50%] sm:max-w-lg",
         className
       )}
       {...props}
 >
 {children}
 <DialogPrimitive.Close className="absolute right-4 top-4 rounded-md p-1 text-fg-subtle transition-colors hover:bg-fg/[0.06] hover:text-fg focus:outline-none focus:ring-1 focus:ring-brand/60 disabled:pointer-events-none">
 <X className="h-4 w-4" />
 <span className="sr-only">Cerrar</span>
 </DialogPrimitive.Close>
 {resizable && (
 <button
 type="button"
 aria-label="Redimensionar ventana"
 title="Arrastra para cambiar el tamaño"
 onPointerDown={startResize}
 className="absolute bottom-0 right-0 z-10 h-5 w-5 cursor-nwse-resize touch-none text-fg-subtle/70 hover:text-fg"
 >
 <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-5 w-5" aria-hidden>
 <path d="M17 7 L7 17 M17 12 L12 17" strokeLinecap="round" />
 </svg>
 </button>
 )}
 </DialogPrimitive.Content>
 </DialogPortal>
 );
});
DialogContent.displayName = DialogPrimitive.Content.displayName;

const DialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div data-dialog-drag=""
    className={cn(
      "flex flex-col space-y-1.5 text-center sm:text-left",
      className
    )}
    {...props}
  />
);
DialogHeader.displayName = "DialogHeader";

const DialogFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
      className
    )}
    {...props}
  />
);
DialogFooter.displayName = "DialogFooter";

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn(
      "text-body font-medium leading-none tracking-tight text-fg",
      className
    )}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-small leading-relaxed text-fg-muted", className)}
    {...props}
  />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};