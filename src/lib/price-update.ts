// Subida masiva de precios públicos del inventario.
//
// Fórmula segura (sin eval) sobre x = precio de compra (cost):
//   x+5      -> costo + $5
//   x+35%    -> costo + 35 % del costo        (N% = N % de x)
//   x/0.70   -> costo / 0.70
//   (x+2)*1.2, x*1.35, 25 ...
//
// Módulo PURO (sin Prisma ni React): lo usan la API (vista previa y
// aplicación), el diálogo del inventario (prueba rápida) y las pruebas.

export const PRICE_FORMULA_MAX_LENGTH = 60;
export const MAX_PRICE_RESULT = 10_000_000;

export class PriceFormulaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PriceFormulaError';
  }
}

type FormulaToken =
  | { kind: 'num'; value: number }
  | { kind: 'x' }
  | { kind: 'op'; op: '+' | '-' | '*' | '/' }
  | { kind: 'paren'; value: '(' | ')' }
  | { kind: 'pct' };

function tokenize(source: string): FormulaToken[] {
  const tokens: FormulaToken[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === 'x' || ch === 'X') {
      tokens.push({ kind: 'x' });
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < source.length && /[0-9.]/.test(source[j])) j++;
      const raw = source.slice(i, j);
      if (!/^\d+(\.\d+)?$/.test(raw)) {
        throw new PriceFormulaError(`Número inválido: "${raw}" (usa punto decimal, p. ej. 0.70)`);
      }
      tokens.push({ kind: 'num', value: Number.parseFloat(raw) });
      i = j;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push({ kind: 'op', op: ch });
      i++;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ kind: 'paren', value: ch });
      i++;
      continue;
    }
    if (ch === '%') {
      tokens.push({ kind: 'pct' });
      i++;
      continue;
    }
    if (ch === '×' || ch === '✕') {
      tokens.push({ kind: 'op', op: '*' });
      i++;
      continue;
    }
    if (ch === '÷') {
      tokens.push({ kind: 'op', op: '/' });
      i++;
      continue;
    }
    if (ch === '−' || ch === '–') {
      tokens.push({ kind: 'op', op: '-' });
      i++;
      continue;
    }
    if (ch === ',') {
      throw new PriceFormulaError('Usa punto para los decimales (p. ej. 0.70), no coma');
    }
    throw new PriceFormulaError(`Carácter no permitido: "${ch}"`);
  }
  return tokens;
}

/** Recursive-descent: expr := term (('+'|'-') term)*; term := factor (('*'|'/') factor)*. */
function parseFormula(tokens: FormulaToken[], x: number): number {
  let pos = 0;
  const peek = () => tokens[pos];

  function factor(): number {
    const t = peek();
    if (!t) throw new PriceFormulaError('La fórmula está incompleta');
    if (t.kind === 'op' && (t.op === '+' || t.op === '-')) {
      pos++;
      const v = factor();
      return t.op === '-' ? -v : v;
    }
    let value: number;
    if (t.kind === 'num') {
      pos++;
      value = t.value;
      if (peek()?.kind === 'pct') {
        pos++;
        value = (value / 100) * x; // 35% = 35 % del costo (x)
      }
      return value;
    }
    if (t.kind === 'x') {
      pos++;
      return x;
    }
    if (t.kind === 'paren' && t.value === '(') {
      pos++;
      value = expression();
      const close = peek();
      if (!close || close.kind !== 'paren' || close.value !== ')') {
        throw new PriceFormulaError('Falta cerrar un paréntesis');
      }
      pos++;
      return value;
    }
    throw new PriceFormulaError('La fórmula no es válida');
  }

  function term(): number {
    let value = factor();
    for (;;) {
      const t = peek();
      if (!t || t.kind !== 'op' || (t.op !== '*' && t.op !== '/')) break;
      pos++;
      const right = factor();
      if (t.op === '*') {
        value = value * right;
      } else {
        if (right === 0) throw new PriceFormulaError('División entre cero');
        value = value / right;
      }
    }
    return value;
  }

  function expression(): number {
    let value = term();
    for (;;) {
      const t = peek();
      if (!t || t.kind !== 'op' || (t.op !== '+' && t.op !== '-')) break;
      pos++;
      const right = term();
      value = t.op === '+' ? value + right : value - right;
    }
    return value;
  }

  const result = expression();
  if (pos < tokens.length) throw new PriceFormulaError('Sobra parte de la fórmula');
  return result;
}

/** Valida sintaxis (sin evaluar contra un costo real). Lanza PriceFormulaError si no sirve. */
export function validatePriceFormulaSyntax(expression: string): string {
  if (typeof expression !== 'string') throw new PriceFormulaError('La fórmula debe ser texto');
  const trimmed = expression.trim();
  if (!trimmed) throw new PriceFormulaError('Escribe la fórmula del nuevo precio (p. ej. x+35%)');
  if (trimmed.length > PRICE_FORMULA_MAX_LENGTH) {
    throw new PriceFormulaError(`La fórmula es demasiado larga (máximo ${PRICE_FORMULA_MAX_LENGTH} caracteres)`);
  }
  const raw = parseFormula(tokenize(trimmed), 10);
  if (!Number.isFinite(raw)) throw new PriceFormulaError('El resultado de la fórmula no es un número válido');
  return trimmed;
}

/**
 * Evalúa la fórmula con el costo dado y devuelve el precio público final.
 * - roundCeil: redondea al entero mayor más cercano (10.2 -> 11; 10.0 -> 10).
 * - sin roundCeil: 2 decimales (centavos).
 */
export function evaluatePriceFormula(
  expression: string,
  cost: number,
  options: { roundCeil?: boolean } = {}
): number {
  const trimmed = validatePriceFormulaSyntax(expression);
  if (!Number.isFinite(cost)) throw new PriceFormulaError('El costo del producto no es válido');
  const raw = parseFormula(tokenize(trimmed), cost);
  if (!Number.isFinite(raw)) throw new PriceFormulaError('El resultado de la fórmula no es un número válido');
  if (raw <= 0) throw new PriceFormulaError('La fórmula da un precio de 0 o negativo');
  if (raw > MAX_PRICE_RESULT) throw new PriceFormulaError('El resultado de la fórmula es demasiado alto');
  // Mitiga el error de coma flotante (10 * 1.1 = 11.000000000000002 no debe subir a 12).
  const millesimal = Math.round(raw * 1e6) / 1e6;
  if (options.roundCeil) return Math.ceil(millesimal - 1e-9);
  return Math.round(millesimal * 100) / 100;
}

/** Precio de venta con 1 decimal (redondeo a centavos) para mostrar en la UI. */
export function roundMoney2(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

export function formatFormulaNumber(v: number): string {
  return Number.isInteger(v) ? String(v) : String(roundMoney2(v));
}

// ---------------------------------------------------------------------------
// Criterios combinables (AND). El margen de ganancia = (precio - costo) / precio.
// ---------------------------------------------------------------------------

export interface PriceCriteria {
  q?: string;
  departmentId?: number | null;
  supplierId?: number | 'none' | null;
  active?: 'true' | 'false' | 'all';
  priceMin?: number | null;
  priceMax?: number | null;
  costMin?: number | null;
  costMax?: number | null;
  stockMin?: number | null;
  stockMax?: number | null;
  marginMin?: number | null;
  marginMax?: number | null;
}

export interface PriceProductRow {
  id: number;
  name: string;
  barcode: string;
  price: number;
  cost: number;
  stock: number;
  active: boolean;
  departmentId: number | null;
  supplierId: number | null;
  supplierIds: number[];
}

/** Margen de ganancia en % sobre el precio de venta; null si el precio es <= 0. */
export function marginPercent(price: number, cost: number): number | null {
  if (!Number.isFinite(price) || price <= 0) return null;
  return ((price - cost) / price) * 100;
}

function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function sanitizeCriteria(input: unknown): { criteria: PriceCriteria; errors: string[] } {
  const errors: string[] = [];
  const c: PriceCriteria = {};
  if (!input || typeof input !== 'object') return { criteria: c, errors };
  const raw = input as Record<string, unknown>;

  if (typeof raw.q === 'string' && raw.q.trim()) c.q = raw.q.trim();

  if (raw.departmentId !== undefined && raw.departmentId !== null && raw.departmentId !== '' && raw.departmentId !== 'all') {
    const n = Number(raw.departmentId);
    if (!Number.isInteger(n) || n <= 0) errors.push('Departamento inválido');
    else c.departmentId = n;
  }

  if (raw.supplierId !== undefined && raw.supplierId !== null && raw.supplierId !== '' && raw.supplierId !== 'all') {
    if (raw.supplierId === 'none') c.supplierId = 'none';
    else {
      const n = Number(raw.supplierId);
      if (!Number.isInteger(n) || n <= 0) errors.push('Proveedor inválido');
      else c.supplierId = n;
    }
  }

  if (raw.active === 'true' || raw.active === 'false' || raw.active === 'all') c.active = raw.active;

  const numericFields: Array<[keyof PriceCriteria, string]> = [
    ['priceMin', 'Precio mínimo'],
    ['priceMax', 'Precio máximo'],
    ['costMin', 'Costo mínimo'],
    ['costMax', 'Costo máximo'],
    ['stockMin', 'Stock mínimo'],
    ['stockMax', 'Stock máximo'],
    ['marginMin', 'Margen mínimo'],
    ['marginMax', 'Margen máximo'],
  ];
  for (const [key, label] of numericFields) {
    const v = raw[key];
    if (v === undefined || v === null || v === '') continue;
    const n = Number(v);
    if (!Number.isFinite(n)) {
      errors.push(`${label}: valor no válido`);
      continue;
    }
    (c as unknown as Record<string, number>)[key as string] = n;
  }

  const pairs: Array<[keyof PriceCriteria, keyof PriceCriteria, string]> = [
    ['priceMin', 'priceMax', 'Precio'],
    ['costMin', 'costMax', 'Costo'],
    ['stockMin', 'stockMax', 'Stock'],
    ['marginMin', 'marginMax', 'Margen'],
  ];
  for (const [lo, hi, label] of pairs) {
    const a = c[lo] as number | undefined;
    const b = c[hi] as number | undefined;
    if (typeof a === 'number' && typeof b === 'number' && a > b) {
      errors.push(`${label}: el mínimo (${a}) no puede ser mayor que el máximo (${b})`);
    }
  }
  return { criteria: c, errors };
}

export function hasActiveCriteria(c: PriceCriteria): boolean {
  return Boolean(
    c.q ||
      c.departmentId != null ||
      c.supplierId != null ||
      c.active === 'true' ||
      c.active === 'false' ||
      c.priceMin != null ||
      c.priceMax != null ||
      c.costMin != null ||
      c.costMax != null ||
      c.stockMin != null ||
      c.stockMax != null ||
      c.marginMin != null ||
      c.marginMax != null
  );
}

export function matchesCriteria(p: PriceProductRow, c: PriceCriteria): boolean {
  if (c.q) {
    const needle = normalizeText(c.q);
    const hay = normalizeText(`${p.name} ${p.barcode}`);
    if (!hay.includes(needle)) return false;
  }
  if (c.departmentId != null && p.departmentId !== c.departmentId) return false;
  if (c.supplierId === 'none') {
    if (p.supplierId !== null || p.supplierIds.length > 0) return false;
  } else if (typeof c.supplierId === 'number') {
    if (p.supplierId !== c.supplierId && !p.supplierIds.includes(c.supplierId)) return false;
  }
  if (c.active === 'true' && !p.active) return false;
  if (c.active === 'false' && p.active) return false;
  if (c.priceMin != null && !(p.price >= c.priceMin)) return false;
  if (c.priceMax != null && !(p.price <= c.priceMax)) return false;
  if (c.costMin != null && !(p.cost >= c.costMin)) return false;
  if (c.costMax != null && !(p.cost <= c.costMax)) return false;
  if (c.stockMin != null && !(p.stock >= c.stockMin)) return false;
  if (c.stockMax != null && !(p.stock <= c.stockMax)) return false;
  if (c.marginMin != null || c.marginMax != null) {
    const m = marginPercent(p.price, p.cost);
    if (m === null) return false;
    if (c.marginMin != null && m < c.marginMin) return false;
    if (c.marginMax != null && m > c.marginMax) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Plan de actualización: unión de (criterios) ∪ (selección manual).
// ---------------------------------------------------------------------------

export interface PriceUpdateInput {
  formula: string;
  roundCeil?: boolean;
  criteria?: unknown;
  ids?: unknown;
  skipNoCost?: boolean;
  allowBelowCost?: boolean;
}

export interface PriceChange {
  id: number;
  name: string;
  barcode: string;
  cost: number;
  oldPrice: number;
  newPrice: number;
  marginBefore: number | null;
  marginAfter: number | null;
  delta: number;
  deltaPct: number | null;
  belowCost: boolean;
  bigJump: boolean;
}

export interface PriceTargetError {
  id: number;
  name: string;
  message: string;
}

export interface PricePlan {
  formulaValid: boolean;
  formulaError: string | null;
  criteriaErrors: string[];
  criteria: PriceCriteria;
  criteriaActive: boolean;
  byCriteria: number;
  bySelection: number;
  omittedNoCost: number;
  targets: number;
  /** Primeros objetivos con su costo/precio/margen (para la UI aun sin fórmula). */
  targetSample: Array<{ id: number; name: string; barcode: string; cost: number; price: number; marginBefore: number | null }>;
  changes: PriceChange[];
  errors: PriceTargetError[];
  belowCost: PriceChange[];
  bigJumpCount: number;
  unchangedCount: number;
  changedCount: number;
  stats: { avgDeltaPct: number | null; totalBefore: number; totalAfter: number };
  checksum: string;
  canApply: boolean;
  blockReasons: string[];
}

function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function sanitizeIds(input: unknown): number[] {
  if (!Array.isArray(input)) return [];
  const out = new Set<number>();
  for (const v of input) {
    const n = Number(v);
    if (Number.isInteger(n) && n > 0) out.add(n);
  }
  return Array.from(out).sort((a, b) => a - b);
}

export function computePricePlan(products: PriceProductRow[], input: PriceUpdateInput): PricePlan {
  const { criteria, errors: criteriaErrors } = sanitizeCriteria(input.criteria);
  const ids = sanitizeIds(input.ids);
  const roundCeil = input.roundCeil === true;
  const skipNoCost = input.skipNoCost !== false; // por defecto sí (solo afecta a los criterios)
  const allowBelowCost = input.allowBelowCost === true;

  let formulaValid = true;
  let formulaError: string | null = null;
  try {
    validatePriceFormulaSyntax(input.formula);
  } catch (e) {
    formulaValid = false;
    formulaError = e instanceof PriceFormulaError ? e.message : 'La fórmula no es válida';
  }

  const criteriaActive = hasActiveCriteria(criteria);
  const criteriaMatches = criteriaActive ? products.filter((p) => matchesCriteria(p, criteria)) : [];
  const manualIds = new Set(ids);
  const manualMatches = ids.length > 0 ? products.filter((p) => manualIds.has(p.id)) : [];

  // Unión: criterios + selección manual explícita. Los productos sin costo se
  // omiten solo cuando llegan por criterios (un elegido a mano se respeta y, si
  // la fórmula falla con él, se informa como error bloqueante).
  const union = new Map<number, PriceProductRow>();
  let omittedNoCost = 0;
  for (const p of criteriaMatches) {
    if (skipNoCost && !(p.cost > 0)) {
      omittedNoCost++;
      continue;
    }
    union.set(p.id, p);
  }
  for (const p of manualMatches) union.set(p.id, p);

  const targets = Array.from(union.values()).sort((a, b) => a.name.localeCompare(b.name, 'es'));

  const changes: PriceChange[] = [];
  const errors: PriceTargetError[] = [];
  if (formulaValid) {
    for (const p of targets) {
      try {
        const newPrice = evaluatePriceFormula(input.formula, p.cost, { roundCeil });
        const delta = roundMoney2(newPrice - p.price);
        changes.push({
          id: p.id,
          name: p.name,
          barcode: p.barcode,
          cost: p.cost,
          oldPrice: p.price,
          newPrice,
          marginBefore: marginPercent(p.price, p.cost),
          marginAfter: marginPercent(newPrice, p.cost),
          delta,
          deltaPct: p.price > 0 ? (delta / p.price) * 100 : null,
          belowCost: newPrice < p.cost,
          bigJump: p.price > 0 && newPrice > p.price * 3,
        });
      } catch (e) {
        const message =
          e instanceof PriceFormulaError
            ? `Costo $${formatFormulaNumber(p.cost)}: ${e.message}`
            : 'No se pudo calcular el precio';
        errors.push({ id: p.id, name: p.name, message });
      }
    }
  }

  const belowCost = changes.filter((c) => c.belowCost);
  const changedCount = changes.filter((c) => c.newPrice !== c.oldPrice).length;
  const unchangedCount = changes.length - changedCount;
  const withPct = changes.filter((c) => c.deltaPct !== null);
  const avgDeltaPct = withPct.length
    ? roundMoney2(withPct.reduce((acc, c) => acc + (c.deltaPct ?? 0), 0) / withPct.length)
    : null;
  const totalBefore = roundMoney2(changes.reduce((acc, c) => acc + c.oldPrice, 0));
  const totalAfter = roundMoney2(changes.reduce((acc, c) => acc + c.newPrice, 0));

  // Checksum determinista de TODO el plan: si algo cambia entre la vista previa
  // y la aplicación (precio/costo/conjunto/fórmula), la API rechaza con 409.
  const checksum = fnv1a(
    [
      input.formula.trim(),
      roundCeil ? 'ceil' : 'cent',
      skipNoCost ? 'skip0' : 'all',
      JSON.stringify(criteria),
      ids.join(','),
      targets.map((p) => `${p.id}:${p.price}:${p.cost}`).join(';'),
    ].join('|')
  );

  const blockReasons: string[] = [];
  if (!formulaValid) blockReasons.push(formulaError ?? 'La fórmula no es válida');
  if (criteriaErrors.length > 0) blockReasons.push(criteriaErrors[0]);
  if (!criteriaActive && ids.length === 0) blockReasons.push('Define al menos un criterio o marca productos a mano');
  if (formulaValid && errors.length > 0) {
    blockReasons.push(
      `${errors.length} producto(s) no se pueden calcular con esa fórmula (p. ej. ${errors[0].name}: ${errors[0].message})`
    );
  }
  if (formulaValid && errors.length === 0 && targets.length === 0 && (criteriaActive || ids.length > 0)) {
    blockReasons.push('Ningún producto coincide con los criterios o la selección');
  }
  if (formulaValid && errors.length === 0 && targets.length > 0 && changedCount === 0) {
    blockReasons.push('La fórmula no cambia el precio de ningún producto');
  }
  if (belowCost.length > 0 && !allowBelowCost) {
    blockReasons.push(`${belowCost.length} producto(s) quedarían por debajo de su costo`);
  }

  const canApply = blockReasons.length === 0;

  return {
    formulaValid,
    formulaError,
    criteriaErrors,
    criteria,
    criteriaActive,
    byCriteria: criteriaMatches.length,
    bySelection: manualMatches.length,
    omittedNoCost,
    targets: targets.length,
    targetSample: targets.slice(0, 100).map((p) => ({
      id: p.id,
      name: p.name,
      barcode: p.barcode,
      cost: p.cost,
      price: p.price,
      marginBefore: marginPercent(p.price, p.cost),
    })),
    changes,
    errors,
    belowCost,
    bigJumpCount: changes.filter((c) => c.bigJump).length,
    unchangedCount,
    changedCount,
    stats: { avgDeltaPct, totalBefore, totalAfter },
    checksum,
    canApply,
    blockReasons,
  };
}

// ---------------------------------------------------------------------------
// Deshacer un lote de subida de precios (historial).
// ---------------------------------------------------------------------------

export interface PriceUndoItem {
  id: number;
  name: string;
  oldPrice: number;
  newPrice: number;
}

export interface PriceUndoConflict {
  id: number;
  name: string;
  currentPrice: number;
  oldPrice: number;
  newPrice: number;
}

export interface PriceUndoPlan {
  /** Productos cuyo precio sigue igual al que dejó la subida: se devuelven a oldPrice. */
  revert: PriceUndoItem[];
  /** Ya están en oldPrice (p. ej. otra subida los devolvió): nada que hacer. */
  alreadyOld: number;
  /** El producto ya no existe. */
  missing: number;
  /** El precio cambió después de la subida: no se toca y se informa. */
  conflicts: PriceUndoConflict[];
}

const PRICE_EPS = 0.005;

export function planPriceUndo(
  items: PriceUndoItem[],
  current: Record<number, number | undefined>
): PriceUndoPlan {
  const plan: PriceUndoPlan = { revert: [], alreadyOld: 0, missing: 0, conflicts: [] };
  for (const item of items) {
    const cur = current[item.id];
    if (typeof cur !== 'number' || !Number.isFinite(cur)) {
      plan.missing++;
      continue;
    }
    if (Math.abs(cur - item.oldPrice) <= PRICE_EPS) {
      plan.alreadyOld++;
    } else if (Math.abs(cur - item.newPrice) <= PRICE_EPS) {
      plan.revert.push(item);
    } else {
      plan.conflicts.push({
        id: item.id,
        name: item.name,
        currentPrice: cur,
        oldPrice: item.oldPrice,
        newPrice: item.newPrice,
      });
    }
  }
  return plan;
}
