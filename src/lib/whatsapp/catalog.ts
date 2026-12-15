// Búsqueda difusa de catálogo para clientes (§7.4): trigramas, sin inventar.
// La usa el flujo de WhatsApp de clientes y se prueba por separado.

export interface CatalogItem {
  id: number;
  name: string;
  price: number;
  stock: number;
  active: boolean;
}

export function normalizeText(s: string): string {
  return (s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function trigrams(s: string): Set<string> {
  const padded = ` ${s} `;
  const out = new Set<string>();
  for (let i = 0; i < padded.length - 2; i++) out.add(padded.slice(i, i + 3));
  return out;
}

/** Coeficiente de Dice sobre trigramas (0 a 1). */
export function similarity(a: string, b: string): number {
  const A = trigrams(normalizeText(a));
  const B = trigrams(normalizeText(b));
  if (A.size === 0 || B.size === 0) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return (2 * inter) / (A.size + B.size);
}

export function queryFromQuestion(text: string): string | null {
  const t = normalizeText(text);
  if (!t) return null;
  return t
    .replace(/^(hola|buenas|buenos dias|buenas tardes|buenas noches)\s+/, "")
    .replace(/\b(tienen|tienes|hay|venden|manejan|busco|necesito|quiero|algun|alguna|algo de)\b/g, " ")
    .replace(/\b(producto|medicamento|de|para|el|la|los|las|un|una|por favor|gracias|que)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function looksLikeStockQuestion(text: string): boolean {
  const t = normalizeText(text);
  return /\b(tienen|tienes|hay|venden|manejan|busco|necesito|quiero|disponible|existencias?)\b/.test(t);
}

export interface CatalogMatch {
  item: CatalogItem;
  score: number;
}

/** Ranking por similitud + coincidencia parcial; umbral 0.34. */
export function searchCatalog(query: string, items: CatalogItem[], limit = 3): CatalogMatch[] {
  const q = normalizeText(query);
  if (!q) return [];
  const scored: CatalogMatch[] = [];
  for (const item of items) {
    if (!item.active) continue;
    const n = normalizeText(item.name);
    let score = similarity(q, n);
    if (n.includes(q)) score = Math.max(score, 0.9);
    // también vale si TODAS las palabras de la consulta aparecen en el nombre
    const words = q.split(" ").filter((w) => w.length >= 3);
    if (words.length > 0 && words.every((w) => n.includes(w))) score = Math.max(score, 0.8);
    if (score >= 0.34) scored.push({ item, score });
  }
  return scored.sort((a, b) => b.score - a.score || b.item.stock - a.item.stock).slice(0, limit);
}
