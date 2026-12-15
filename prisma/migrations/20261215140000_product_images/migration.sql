-- Imágenes de producto (DISENO-MEJORAS-13 §2). Migración aditiva.
ALTER TABLE "products" ADD COLUMN "image_path" TEXT;
ALTER TABLE "products" ADD COLUMN "image_updated_at" DATETIME;
