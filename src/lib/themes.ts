// Paletas de color y fuentes configurables del negocio.
// Las variables se sobreescriben en <html> en tiempo de ejecución:
// Tailwind v4 compila utilidades como var(--color-brand), así que
// cambiar estos valores cambia botones, badges, rings y acentos en vivo.
//
// CADA paleta define pares claro/oscuro para TODAS las variables de acento
// del sistema: primary, brand, brand-strong, ring y la familia ok-*
// (estados de éxito). Sin esto, los elementos que usan bg-brand/text-brand
// (la mayoría de la UI) se quedaban con el verde original al cambiar de
// paleta — y al recargar la página, incluso la paleta elegida se perdía.

export interface PaletteVars {
 "--color-primary": string;
 "--color-primary-foreground": string;
 "--color-brand": string;
 "--color-brand-strong": string;
 "--color-ring": string;
 "--color-ok-500": string;
 "--color-ok-600": string;
 "--color-ok-700": string;
}

export interface PaletteDef {
 id: string;
 name: string;
 swatch: string;
 // Valores para modo claro (fondo blanco): tonos 600-700
 light: PaletteVars;
 // Valores para modo oscuro (fondo casi negro): tonos más claros 500
 dark: PaletteVars;
}

export const PALETTES: PaletteDef[] = [
 {
 id: "emerald",
 name: "Esmeralda",
 swatch: "#059669",
 light: {
 "--color-primary": "#059669",
 "--color-primary-foreground": "#ffffff",
 "--color-brand": "#059669",
 "--color-brand-strong": "#047857",
 "--color-ring": "#059669",
 "--color-ok-500": "#10b981",
 "--color-ok-600": "#059669",
 "--color-ok-700": "#047857",
 },
 dark: {
 "--color-primary": "#10b981",
 "--color-primary-foreground": "#08120d",
 "--color-brand": "#10b981",
 "--color-brand-strong": "#059669",
 "--color-ring": "#10b981",
 "--color-ok-500": "#34d399",
 "--color-ok-600": "#10b981",
 "--color-ok-700": "#059669",
 },
 },
 {
 id: "azul",
 name: "Azul",
 swatch: "#2563eb",
 light: {
 "--color-primary": "#2563eb",
 "--color-primary-foreground": "#ffffff",
 "--color-brand": "#2563eb",
 "--color-brand-strong": "#1d4ed8",
 "--color-ring": "#2563eb",
 "--color-ok-500": "#3b82f6",
 "--color-ok-600": "#2563eb",
 "--color-ok-700": "#1d4ed8",
 },
 dark: {
 "--color-primary": "#3b82f6",
 "--color-primary-foreground": "#0a1225",
 "--color-brand": "#3b82f6",
 "--color-brand-strong": "#2563eb",
 "--color-ring": "#3b82f6",
 "--color-ok-500": "#60a5fa",
 "--color-ok-600": "#3b82f6",
 "--color-ok-700": "#2563eb",
 },
 },
 {
 id: "violeta",
 name: "Violeta",
 swatch: "#7c3aed",
 light: {
 "--color-primary": "#7c3aed",
 "--color-primary-foreground": "#ffffff",
 "--color-brand": "#7c3aed",
 "--color-brand-strong": "#6d28d9",
 "--color-ring": "#7c3aed",
 "--color-ok-500": "#8b5cf6",
 "--color-ok-600": "#7c3aed",
 "--color-ok-700": "#6d28d9",
 },
 dark: {
 "--color-primary": "#8b5cf6",
 "--color-primary-foreground": "#130b24",
 "--color-brand": "#8b5cf6",
 "--color-brand-strong": "#7c3aed",
 "--color-ring": "#8b5cf6",
 "--color-ok-500": "#a78bfa",
 "--color-ok-600": "#8b5cf6",
 "--color-ok-700": "#7c3aed",
 },
 },
 {
 id: "rosa",
 name: "Rosa",
 swatch: "#db2777",
 light: {
 "--color-primary": "#db2777",
 "--color-primary-foreground": "#ffffff",
 "--color-brand": "#db2777",
 "--color-brand-strong": "#be185d",
 "--color-ring": "#db2777",
 "--color-ok-500": "#ec4899",
 "--color-ok-600": "#db2777",
 "--color-ok-700": "#be185d",
 },
 dark: {
 "--color-primary": "#ec4899",
 "--color-primary-foreground": "#2a0a19",
 "--color-brand": "#ec4899",
 "--color-brand-strong": "#db2777",
 "--color-ring": "#ec4899",
 "--color-ok-500": "#f472b6",
 "--color-ok-600": "#ec4899",
 "--color-ok-700": "#db2777",
 },
 },
 {
 id: "naranja",
 name: "Naranja",
 swatch: "#ea580c",
 light: {
 "--color-primary": "#ea580c",
 "--color-primary-foreground": "#ffffff",
 "--color-brand": "#ea580c",
 "--color-brand-strong": "#c2410c",
 "--color-ring": "#ea580c",
 "--color-ok-500": "#f97316",
 "--color-ok-600": "#ea580c",
 "--color-ok-700": "#c2410c",
 },
 dark: {
 "--color-primary": "#f97316",
 "--color-primary-foreground": "#2a1206",
 "--color-brand": "#f97316",
 "--color-brand-strong": "#ea580c",
 "--color-ring": "#f97316",
 "--color-ok-500": "#fb923c",
 "--color-ok-600": "#f97316",
 "--color-ok-700": "#ea580c",
 },
 },
 {
 id: "teal",
 name: "Turquesa",
 swatch: "#0d9488",
 light: {
 "--color-primary": "#0d9488",
 "--color-primary-foreground": "#ffffff",
 "--color-brand": "#0d9488",
 "--color-brand-strong": "#0f766e",
 "--color-ring": "#0d9488",
 "--color-ok-500": "#14b8a6",
 "--color-ok-600": "#0d9488",
 "--color-ok-700": "#0f766e",
 },
 dark: {
 "--color-primary": "#14b8a6",
 "--color-primary-foreground": "#041f1c",
 "--color-brand": "#14b8a6",
 "--color-brand-strong": "#0d9488",
 "--color-ring": "#14b8a6",
 "--color-ok-500": "#2dd4bf",
 "--color-ok-600": "#14b8a6",
 "--color-ok-700": "#0d9488",
 },
 },
 {
 id: "rojo",
 name: "Rojo",
 swatch: "#b91c1c",
 light: {
 "--color-primary": "#b91c1c",
 "--color-primary-foreground": "#ffffff",
 "--color-brand": "#b91c1c",
 "--color-brand-strong": "#991b1b",
 "--color-ring": "#b91c1c",
 "--color-ok-500": "#ef4444",
 "--color-ok-600": "#b91c1c",
 "--color-ok-700": "#991b1b",
 },
 dark: {
 "--color-primary": "#ef4444",
 "--color-primary-foreground": "#2a0808",
 "--color-brand": "#ef4444",
 "--color-brand-strong": "#b91c1c",
 "--color-ring": "#ef4444",
 "--color-ok-500": "#f87171",
 "--color-ok-600": "#ef4444",
 "--color-ok-700": "#b91c1c",
 },
 },
];

export interface FontDef {
 id: string;
 name: string;
 stack: string;
}

// Fuentes del sistema (sin descargas externas): funcionan offline y
// traen soporte completo de acentos y la ñ.
export const APP_FONTS: FontDef[] = [
 {
 id: "sistema",
 name: "Sistema (predeterminada)",
 stack: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
 },
 {
 id: "moderna",
 name: "Moderna",
 stack: "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif",
 },
 {
 id: "verdana",
 name: "Verdana",
 stack: "Verdana, Geneva, Tahoma, sans-serif",
 },
 {
 id: "trebuchet",
 name: "Trebuchet",
 stack: "'Trebuchet MS', 'Lucida Grande', 'Lucida Sans Unicode', sans-serif",
 },
 {
 id: "clasica",
 name: "Clásica (serif)",
 stack: "Georgia, 'Times New Roman', Times, serif",
 },
 {
 id: "consola",
 name: "Consola",
 stack: "'Consolas', 'Courier New', monospace",
 },
];

export const THEME_STORAGE_KEY = "pos-theme";

export interface SavedTheme {
 paletteId: string;
 fontId: string;
 vars: Record<string, string>;
 font: string;
}

export function getSavedTheme(): SavedTheme | null {
 try {
 const raw = localStorage.getItem(THEME_STORAGE_KEY);
 if (!raw) return null;
 const parsed = JSON.parse(raw) as SavedTheme;
 if (!parsed.paletteId || typeof parsed.font !== "string") return null;
 return parsed;
 } catch {
 return null;
 }
}

// Fuente predeterminada: no pisa --font-sans (Instrument Sans del layout).
const DEFAULT_FONT_ID = "sistema";

// CSS de la paleta (claro y oscuro) + fuente, listo para inyectar en <head>
// desde el servidor. Así el color elegido en Configuración se aplica en el
// primer pintado sin depender de cookies ni de localStorage (se lee de la BD).
export function themeCss(paletteId: string, fontId: string): string {
 const palette = PALETTES.find((p) => p.id === paletteId) ?? PALETTES[0];
 const font = APP_FONTS.find((f) => f.id === fontId) ?? APP_FONTS[0];
 const decls = (vars: PaletteVars) =>
 Object.entries(vars)
 .map(([k, v]) => `${k}:${v}`)
 .join(";");
 const fontVars = font.id === DEFAULT_FONT_ID ? "" : `;--font-sans:${font.stack}`;
 return `:root{${decls(palette.light)};--app-font:${font.stack}${fontVars}}:root.dark{${decls(palette.dark)}}`;
}

// Aplica la paleta+fuente al <html>. Elige el set claro/oscuro según la
// clase .dark vigente. Llamar de nuevo cuando cambie el modo claro/oscuro.
export function applyTheme(paletteId: string, fontId: string) {
 const palette = PALETTES.find((p) => p.id === paletteId) ?? PALETTES[0];
 const font = APP_FONTS.find((f) => f.id === fontId) ?? APP_FONTS[0];

 const isDark = typeof document !== "undefined" && document.documentElement.classList.contains("dark");
 const colorVars: Record<string, string> = isDark
 ? { ...palette.dark }
 : { ...palette.light };
 const vars: Record<string, string> = { ...colorVars, "--app-font": font.stack };

 const root = document.documentElement;
 for (const [key, value] of Object.entries(vars)) {
 root.style.setProperty(key, value);
 if (font.id === DEFAULT_FONT_ID) root.style.removeProperty("--font-sans");
 else root.style.setProperty("--font-sans", font.stack);
 }
 try {
 localStorage.setItem(
 THEME_STORAGE_KEY,
 JSON.stringify({ paletteId, fontId, vars, font: font.stack } satisfies SavedTheme)
 );
 } catch {
 // localStorage no disponible: el tema aplica solo para esta sesión
 }
}

// Re-aplica el tema guardado (al arrancar la app o al cambiar claro/oscuro).
// Devuelve true si había un tema guardado que aplicar.
export function applySavedTheme(): boolean {
 const saved = getSavedTheme();
 if (!saved) return false;
 applyTheme(saved.paletteId, saved.fontId);
 return true;
}
