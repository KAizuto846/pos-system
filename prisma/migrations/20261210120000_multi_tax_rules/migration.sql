-- Multi-impuesto: orden de aplicación de las reglas (compatibilidad con la regla única existente)
ALTER TABLE "tax_rules" ADD COLUMN "sort_order" INTEGER NOT NULL DEFAULT 0;
CREATE INDEX "tax_rules_sort_order_id_idx" ON "tax_rules"("sort_order", "id");
UPDATE "tax_rules" SET "sort_order" = "id" WHERE "sort_order" = 0;
