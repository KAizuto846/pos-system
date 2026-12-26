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

function readSavedSize(key: string | undefined): { w: number; h: number } | null {
 if (!key || typeof window === "undefined") return null;
 try {
 const raw = window.localStorage.getItem(`pos.dialog.${key}`);
 if (!raw) return null;
 const v = JSON.parse(raw) as { w?: number; h?: number };
 if (typeof v.w === "number" && typeof v.h === "number" && v.w > 0 && v.h > 0) return { w: v.w, h: v.h };
 } catch {
 // localStorage no disponible
 }
 return null;
}

const DialogContent = React.forwardRef<
 React.ElementRef<typeof DialogPrimitive.Content>,
 DialogContentProps
>(({ className, children, resizable, storageKey, style, ...props }, ref) => {
 const innerRef = React.useRef<React.ElementRef<typeof DialogPrimitive.Content> | null>(null);
 React.useImperativeHandle(ref, () => innerRef.current as React.ElementRef<typeof DialogPrimitive.Content>);

 const [pos, setPos] = React.useState({ x: 0, y: 0 });
 const [size, setSize] = React.useState<{ w: number; h: number } | null>(() => readSavedSize(storageKey));
 const dragState = React.useRef<{ startX: number; startY: number; baseX: number; baseY: number } | null>(null);
 const resizeState = React.useRef<{ startX: number; startY: number; baseW: number; baseH: number } | null>(null);

 // Arrastrar: solo si el puntero baja dentro de [data-dialog-drag] (cabecera).
 const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
 if (!resizable) return;
 const target = e.target as HTMLElement | null;
 if (!target || !target.closest("[data-dialog-drag]")) return;
 if (target.closest("button, input, textarea, select, a, [role='button'], [data-no-drag]")) return;
 if (e.button !== 0) return;
 dragState.current = { startX: e.clientX, startY: e.clientY, baseX: pos.x, baseY: pos.y };
 (e.currentTarget as HTMLDivElement).setPointerCapture?.(e.pointerId);
 e.preventDefault();
 };
 const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
 if (dragState.current) {
 const d = dragState.current;
 setPos({ x: d.baseX + (e.clientX - d.startX), y: d.baseY + (e.clientY - d.startY) });
 } else if (resizeState.current) {
 const r = resizeState.current;
 const w = Math.max(360, Math.min(window.innerWidth - 16, r.baseW + (e.clientX - r.startX)));
 const h = Math.max(300, Math.min(window.innerHeight - 16, r.baseH + (e.clientY - r.startY)));
 setSize({ w, h });
 }
 };
 const endPointer = () => {
 if (dragState.current) dragState.current = null;
 if (resizeState.current) {
 resizeState.current = null;
 if (storageKey && size) {
 try {
 window.localStorage.setItem(`pos.dialog.${storageKey}`, JSON.stringify(size));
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
 maxWidth: "none",
 maxHeight: "none",
 transform: `translate(calc(-50% + ${pos.x}px), calc(-50% + ${pos.y}px))`,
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
 "fixed left-[50%] top-[50%] z-50 grid w-full max-w-[calc(100vw-1.5rem)] translate-x-[-50%] translate-y-[-50%] gap-4 rounded-xl border border-line bg-surface p-5 shadow-float duration-200 sm:max-w-lg sm:p-6",
 "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
 "data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95",
 "data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%]",
 "data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%]",
 resizable && "resize-none overflow-hidden sm:max-w-none",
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