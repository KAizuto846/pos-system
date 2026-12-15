-- Retiro de productos con motivo e histórico (DISENO-MEJORAS-13 §1.2)
-- y snapshot de nombre/código en la línea de venta (§1.5).
-- Migración aditiva: solo ADD COLUMN / CREATE INDEX.
ALTER TABLE "products" ADD COLUMN "retired_at" DATETIME;
ALTER TABLE "products" ADD COLUMN "retired_by" INTEGER;
ALTER TABLE "products" ADD COLUMN "retire_reason" TEXT NOT NULL DEFAULT '';
ALTER TABLE "products" ADD COLUMN "retire_note" TEXT NOT NULL DEFAULT '';
ALTER TABLE "products" ADD COLUMN "archived" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS "products_active_retired_at_idx" ON "products"("active", "retired_at");

ALTER TABLE "sale_items" ADD COLUMN "product_name" TEXT NOT NULL DEFAULT '';
ALTER TABLE "sale_items" ADD COLUMN "product_barcode" TEXT NOT NULL DEFAULT '';
