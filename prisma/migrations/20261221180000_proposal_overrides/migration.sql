-- Overrides editables de propuestas de promoción (aditivo)
CREATE TABLE IF NOT EXISTS "proposal_overrides" (
 "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
 "kind" TEXT NOT NULL,
 "product_id" INTEGER,
 "title" TEXT NOT NULL DEFAULT '',
 "reason" TEXT NOT NULL DEFAULT '',
 "discount_pct" REAL,
 "body" TEXT NOT NULL DEFAULT '',
 "audience_hint" TEXT NOT NULL DEFAULT '',
 "updated_by_id" INTEGER,
 "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updated_at" DATETIME NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "proposal_overrides_kind_product_id_key" ON "proposal_overrides"("kind", "product_id");
