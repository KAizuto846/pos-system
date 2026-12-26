// Paleta única para contextos que NO pueden usar variables CSS:
// correo HTML, SVG de reportes, ticket térmico, canvas y metadatos de layout.
// Espejo de los tokens de src/app/globals.css (mantener sincronizado).

/** Tokens de la app (mismos valores que @theme en globals.css). */
export const TOKENS = {
  canvas: "#f3efe7",
  surface: "#fffefb",
  surface2: "#faf7f1",
  surface3: "#ece6da",
  fg: "#1b1813",
  fgMuted: "#554e44",
  fgSubtle: "#6b6255",
  line: "#e0d9cc",
  lineStrong: "#c9bfae",
  brand: "#047857",
  brandStrong: "#065f46",
  danger: "#b91c1c",
  onBrand: "#ffffff",
} as const;

/** Correos HTML y SVG adjuntos (siempre en tema claro, sin CSS vars). */
export const MAIL = {
  bg: "#f9fafb",
  surface: "#ffffff",
  altRow: "#f9fafb",
  border: "#e5e7eb",
  borderSoft: "#f3f4f6",
  ink: "#111827",
  inkSoft: "#1f2937",
  text: "#374151",
  muted: "#6b7280",
  subtle: "#9ca3af",
  header: "#111827",
  onHeader: "#ffffff",
  brand: "#047857",
  warn: "#b45309",
} as const;

/** Documentos imprimibles / exportados (Helios paper). */
export const PRINT = {
  paper: "#ffffff",
  ink: "#16181a",
  soft: "#5c626b",
  muted: "#64748b",
  line: "#e4e6e9",
  band: "#f1f2f4",
  altRow: "#f9fafb",
  success: "#047857",
  warn: "#b45309",
  danger: "#b91c1c",
} as const;

/** Ticket térmico: monocromo. */
export const TICKET = {
  paper: "#ffffff",
  ink: "#000000",
} as const;

/** Cartel promocional (canvas 1080×1080). */
export const POSTER = {
  bg: "#111827",
  accent: "#f59e0b",
  text: "#ffffff",
  muted: "#e5e7eb",
} as const;
