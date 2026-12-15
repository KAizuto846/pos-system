-- Niveles de cliente configurables (DISENO-MEJORAS-13 §10) y nivel congelado
-- en la venta. Migración aditiva: solo CREATE TABLE / ADD COLUMN / CREATE INDEX.
CREATE TABLE IF NOT EXISTS "loyalty_tiers" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "min_spent" REAL,
    "min_purchases" INTEGER,
    "discount_percent" REAL NOT NULL DEFAULT 10,
    "margin_floor_pct" REAL NOT NULL DEFAULT 33.33,
    "color" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "loyalty_tiers_key_key" ON "loyalty_tiers"("key");
CREATE INDEX IF NOT EXISTS "loyalty_tiers_sort_order_idx" ON "loyalty_tiers"("sort_order");

ALTER TABLE "customers" ADD COLUMN "tier_override" TEXT;
ALTER TABLE "customers" ADD COLUMN "tier_since" DATETIME;
ALTER TABLE "sales" ADD COLUMN "customer_tier" TEXT;
