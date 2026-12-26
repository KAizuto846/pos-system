-- FEAT-01: ticket de compra (imagen) o nota de texto adjunta a la recepción
-- de un pedido a proveedor.
ALTER TABLE "supplier_orders" ADD COLUMN "receipt_image_path" TEXT;
ALTER TABLE "supplier_orders" ADD COLUMN "receipt_note" TEXT;
ALTER TABLE "supplier_orders" ADD COLUMN "receipt_updated_at" DATETIME;
