-- Impuesto persistido por venta + total de impuestos por turno
ALTER TABLE "sales" ADD COLUMN "tax_amount" REAL NOT NULL DEFAULT 0;
ALTER TABLE "sales" ADD COLUMN "tax_percentage" REAL NOT NULL DEFAULT 0;
ALTER TABLE "shift_reports" ADD COLUMN "total_tax" REAL NOT NULL DEFAULT 0;
