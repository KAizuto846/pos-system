// Aritmética monetaria centralizada (ADR-0002 §2.4 / D-08).
// El esquema mantiene Float, pero TODOS los importes se calculan en centavos
// enteros y se convierten una sola vez al persistir. Así se evita el drift de
// redondeos entre línea, total, impuesto, ticket y caja.

export function toCents(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round((amount + Number.EPSILON) * 100);
}

export function fromCents(cents: number): number {
  if (!Number.isFinite(cents)) return 0;
  return Math.round(cents) / 100;
}

export function round2(amount: number): number {
  return fromCents(toCents(amount));
}

/** Redondeo histórico de impuestos: hacia arriba al entero (ceil). */
export function roundTaxUp(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.ceil(amount - 1e-9);
}

export function lineTotalCents(unitPriceCents: number, quantity: number): number {
  return Math.round(unitPriceCents) * Math.round(quantity);
}

export function sumCents(values: number[]): number {
  return values.reduce((sum, v) => sum + Math.round(v), 0);
}

/** Aplica un porcentaje en puntos básicos (1% = 100) redondeando a centavos. */
export function percentOfCents(cents: number, percentage: number): number {
  if (!Number.isFinite(cents) || !Number.isFinite(percentage)) return 0;
  return Math.round(cents * (percentage / 100));
}

/** Convierte el precio con impuesto de una regla (ceil al entero por defecto) a centavos. */
export function taxedUnitPriceCents(baseUnitCents: number, percentage: number, roundAmount: boolean): number {
  if (!Number.isFinite(percentage) || percentage <= 0 || baseUnitCents <= 0) return baseUnitCents;
  const base = fromCents(baseUnitCents);
  const raw = base * (1 + percentage / 100);
  const rounded = roundAmount === false ? Math.round(raw * 100) / 100 : Math.ceil(raw - 1e-9);
  return toCents(rounded);
}
