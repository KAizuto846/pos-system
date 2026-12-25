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
    // Claro: tonos 600/700 — el acento como texto y como fondo con texto blanco
    // supera 4.5:1 (AA) sobre el papel #f3efe7 y sobre el blanco.
    light: {
      "--color-primary": "#047857",
      "--color-primary-foreground": "#ffffff",
      "--color-brand": "#047857",
      "--color-brand-strong": "#065f46",
      "--color-ring": "#047857",
      "--color-ok-500": "#10b981",
      "--color-ok-600": "#047857",
      "--color-ok-700": "#065f46",
    },
    // Oscuro: acento brillante con texto oscuro encima; ok-700 es el tono de
    // TEXTO de éxito (claro) para que se lea sobre superficies oscuras.
    dark: {
      "--color-primary": "#10b981",
      "--color-primary-foreground": "#06140e",
      "--color-brand": "#10b981",
      "--color-brand-strong": "#059669",
      "--color-ring": "#10b981",
      "--color-ok-500": "#34d399",
      "--color-ok-600": "#10b981",
      "--color-ok-700": "#6ee7b7",
    },
  },
  {
    id: "azul",
    name: "Azul",
    swatch: "#2563eb",
    // Claro: tonos 600/700 — el acento como texto y como fondo con texto blanco
    // supera 4.5:1 (AA) sobre el papel #f3efe7 y sobre el blanco.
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
    // Oscuro: acento brillante con texto oscuro encima; ok-700 es el tono de
    // TEXTO de éxito (claro) para que se lea sobre superficies oscuras.
    dark: {
      "--color-primary": "#3b82f6",
      "--color-primary-foreground": "#0a1225",
      "--color-brand": "#3b82f6",
      "--color-brand-strong": "#2563eb",
      "--color-ring": "#3b82f6",
      "--color-ok-500": "#60a5fa",
      "--color-ok-600": "#3b82f6",
      "--color-ok-700": "#93c5fd",
    },
  },
  {
    id: "violeta",
    name: "Violeta",
    swatch: "#7c3aed",
    // Claro: tonos 600/700 — el acento como texto y como fondo con texto blanco
    // supera 4.5:1 (AA) sobre el papel #f3efe7 y sobre el blanco.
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
    // Oscuro: acento brillante con texto oscuro encima; ok-700 es el tono de
    // TEXTO de éxito (claro) para que se lea sobre superficies oscuras.
    dark: {
      "--color-primary": "#a78bfa",
      "--color-primary-foreground": "#1a0f33",
      "--color-brand": "#a78bfa",
      "--color-brand-strong": "#8b5cf6",
      "--color-ring": "#a78bfa",
      "--color-ok-500": "#c4b5fd",
      "--color-ok-600": "#a78bfa",
      "--color-ok-700": "#ddd6fe",
    },
  },
  {
    id: "rosa",
    name: "Rosa",
    swatch: "#db2777",
    // Claro: tonos 600/700 — el acento como texto y como fondo con texto blanco
    // supera 4.5:1 (AA) sobre el papel #f3efe7 y sobre el blanco.
    light: {
      "--color-primary": "#be185d",
      "--color-primary-foreground": "#ffffff",
      "--color-brand": "#be185d",
      "--color-brand-strong": "#9d174d",
      "--color-ring": "#be185d",
      "--color-ok-500": "#db2777",
      "--color-ok-600": "#be185d",
      "--color-ok-700": "#9d174d",
    },
    // Oscuro: acento brillante con texto oscuro encima; ok-700 es el tono de
    // TEXTO de éxito (claro) para que se lea sobre superficies oscuras.
    dark: {
      "--color-primary": "#ec4899",
      "--color-primary-foreground": "#2a0a19",
      "--color-brand": "#ec4899",
      "--color-brand-strong": "#db2777",
      "--color-ring": "#ec4899",
      "--color-ok-500": "#f472b6",
      "--color-ok-600": "#ec4899",
      "--color-ok-700": "#f9a8d4",
    },
  },
  {
    id: "naranja",
    name: "Naranja",
    swatch: "#ea580c",
    // Claro: tonos 600/700 — el acento como texto y como fondo con texto blanco
    // supera 4.5:1 (AA) sobre el papel #f3efe7 y sobre el blanco.
    light: {
      "--color-primary": "#c2410c",
      "--color-primary-foreground": "#ffffff",
      "--color-brand": "#c2410c",
      "--color-brand-strong": "#9a3412",
      "--color-ring": "#c2410c",
      "--color-ok-500": "#ea580c",
      "--color-ok-600": "#c2410c",
      "--color-ok-700": "#9a3412",
    },
    // Oscuro: acento brillante con texto oscuro encima; ok-700 es el tono de
    // TEXTO de éxito (claro) para que se lea sobre superficies oscuras.
    dark: {
      "--color-primary": "#f97316",
      "--color-primary-foreground": "#2a1206",
      "--color-brand": "#f97316",
      "--color-brand-strong": "#ea580c",
      "--color-ring": "#f97316",
      "--color-ok-500": "#fb923c",
      "--color-ok-600": "#f97316",
      "--color-ok-700": "#fdba74",
    },
  },
  {
    id: "teal",
    name: "Turquesa",
    swatch: "#0d9488",
    // Claro: tonos 600/700 — el acento como texto y como fondo con texto blanco
    // supera 4.5:1 (AA) sobre el papel #f3efe7 y sobre el blanco.
    light: {
      "--color-primary": "#0f766e",
      "--color-primary-foreground": "#ffffff",
      "--color-brand": "#0f766e",
      "--color-brand-strong": "#115e59",
      "--color-ring": "#0f766e",
      "--color-ok-500": "#0d9488",
      "--color-ok-600": "#0f766e",
      "--color-ok-700": "#115e59",
    },
    // Oscuro: acento brillante con texto oscuro encima; ok-700 es el tono de
    // TEXTO de éxito (claro) para que se lea sobre superficies oscuras.
    dark: {
      "--color-primary": "#14b8a6",
      "--color-primary-foreground": "#041f1c",
      "--color-brand": "#14b8a6",
      "--color-brand-strong": "#0d9488",
      "--color-ring": "#14b8a6",
      "--color-ok-500": "#2dd4bf",
      "--color-ok-600": "#14b8a6",
      "--color-ok-700": "#5eead4",
    },
  },
  {
    id: "rojo",
    name: "Rojo",
    swatch: "#b91c1c",
    // Claro: tonos 600/700 — el acento como texto y como fondo con texto blanco
    // supera 4.5:1 (AA) sobre el papel #f3efe7 y sobre el blanco.
    light: {
      "--color-primary": "#b91c1c",
      "--color-primary-foreground": "#ffffff",
      "--color-brand": "#b91c1c",
      "--color-brand-strong": "#991b1b",
      "--color-ring": "#b91c1c",
      "--color-ok-500": "#dc2626",
      "--color-ok-600": "#b91c1c",
      "--color-ok-700": "#991b1b",
    },
    // Oscuro: acento brillante con texto oscuro encima; ok-700 es el tono de
    // TEXTO de éxito (claro) para que se lea sobre superficies oscuras.
    dark: {
      "--color-primary": "#ef4444",
      "--color-primary-foreground": "#2a0808",
      "--color-brand": "#ef4444",
      "--color-brand-strong": "#b91c1c",
      "--color-ring": "#ef4444",
      "--color-ok-500": "#f87171",
      "--color-ok-600": "#ef4444",
      "--color-ok-700": "#fca5a5",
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
