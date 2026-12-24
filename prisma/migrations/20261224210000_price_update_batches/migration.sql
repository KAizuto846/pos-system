-- Lotes de subida masiva de precio público (historial + deshacer, aditivo)
CREATE TABLE IF NOT EXISTS "price_update_batches" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "user_id" INTEGER,
  "user_name" TEXT NOT NULL DEFAULT '',
  "formula" TEXT NOT NULL,
  "round_ceil" BOOLEAN NOT NULL DEFAULT false,
  "criteria" TEXT NOT NULL DEFAULT '{}',
  "criteria_count" INTEGER NOT NULL DEFAULT 0,
  "selection_count" INTEGER NOT NULL DEFAULT 0,
  "updated_count" INTEGER NOT NULL DEFAULT 0,
  "total_before" REAL NOT NULL DEFAULT 0,
  "total_after" REAL NOT NULL DEFAULT 0,
  "checksum" TEXT NOT NULL DEFAULT '',
  "items" TEXT NOT NULL DEFAULT '[]',
  "undone_at" DATETIME,
  "undone_by" TEXT NOT NULL DEFAULT '',
  "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "price_update_batches_created_at_idx" ON "price_update_batches"("created_at");
