import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// tokens de tamaño propios de Helios (globals.css @theme): sin esto,
// tailwind-merge los confunde con colores `text-*` y al combinar
// `text-canvas` + `text-caption` descarta el color (texto invisible en la
// píldora activa).
const twMerge = extendTailwindMerge({
 extend: {
 classGroups: {
 'font-size': ['text-caption', 'text-small', 'text-body', 'text-title', 'text-h1', 'text-figure', 'text-figure-lg'],
 },
 },
});

export function cn(...inputs: ClassValue[]) {
 return twMerge(clsx(inputs));
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
  }).format(amount);
}

/** Fecha fija para toda la interfaz: "22 dic 2026". */
export function formatDateShort(value: Date | string | number): string {
 const d = new Date(value);
 if (Number.isNaN(d.getTime())) return "—";
 return new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", year: "numeric" })
 .format(d)
 .replace(/\./g, "");
}

/** Fecha y hora en una sola línea y 24 h: "22 dic 2026, 21:53". */
export function formatDateTime(value: Date | string | number): string {
 const d = new Date(value);
 if (Number.isNaN(d.getTime())) return "—";
 return new Intl.DateTimeFormat("es-MX", {
 day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
 })
 .format(d)
 .replace(/\./g, "");
}
