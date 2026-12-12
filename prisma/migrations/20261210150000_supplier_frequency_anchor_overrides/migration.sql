-- Fecha ancla configurable de la frecuencia "cada X días" + ajustes por visita
ALTER TABLE "suppliers" ADD COLUMN "frequency_anchor_date" DATETIME;

CREATE TABLE "supplier_visit_overrides" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "supplier_id" INTEGER NOT NULL,
  "original_date" DATETIME NOT NULL,
  "new_date" DATETIME,
  "kind" TEXT NOT NULL DEFAULT 'moved',
  "note" TEXT NOT NULL DEFAULT '',
  "created_by_id" INTEGER NOT NULL,
  "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" DATETIME NOT NULL,
  CONSTRAINT "supplier_visit_overrides_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "supplier_visit_overrides_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "supplier_visit_overrides_supplier_id_original_date_kind_key" ON "supplier_visit_overrides"("supplier_id", "original_date", "kind");
CREATE INDEX "supplier_visit_overrides_supplier_id_original_date_idx" ON "supplier_visit_overrides"("supplier_id", "original_date");
CREATE INDEX "supplier_visit_overrides_original_date_idx" ON "supplier_visit_overrides"("original_date");
