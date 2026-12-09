-- Rediseño del impuesto por horario:
// 1) "Aplicar durante N horas": duraHours (Float, null = usar endTime clásico).
//    Cuando la regla se fuerza con "Aplicar ahora", se fija forcedUntil =
//    ahora + durationHours y expira sola (status vuelve a "schedule").
// 2) Condiciones adicionales (JSON en taxConditions): array de reglas que
//    amplían el scope clásico:
//    [{ type: "MIN_TOTAL"|"MIN_PRICE"|"DEPARTMENT"|"SUPPLIER"|"PAYMENT"|"HOUR_RANGE", value: ... }]
//    - MIN_TOTAL: { minTotal: number } — solo ventas >= monto
//    - MIN_PRICE: heredado del scope clásico (se conserva)
//    - DEPARTMENT/SUPPLIER: lista de ids permitidos
//    - PAYMENT: lista de nombres de método de pago
//    - HOUR_RANGE: ventana adicional { from: "HH:MM", to: "HH:MM" }

-- Columnas nuevas en TaxRule
ALTER TABLE "tax_rules" ADD COLUMN "duration_hours" REAL;
ALTER TABLE "tax_rules" ADD COLUMN "forced_until" DATETIME;
ALTER TABLE "tax_rules" ADD COLUMN "tax_conditions" TEXT NOT NULL DEFAULT '[]';
