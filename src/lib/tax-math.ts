// Aritmética de impuestos sin dependencias de servidor (usable en cliente y servidor).
// Fuente única de la regla de redondeo por regla:
//   roundAmount !== false  -> se redondea hacia arriba al entero (comportamiento histórico)
//   roundAmount === false  -> precio exacto a 2 decimales (sin redondear al entero)
export function applyTaxRate(base: number, percentage: number, roundAmount?: boolean): number {
  if (!percentage || base <= 0) return base;
  const raw = base * (1 + percentage / 100);
  return roundAmount === false ? Math.round(raw * 100) / 100 : Math.ceil(raw);
}
