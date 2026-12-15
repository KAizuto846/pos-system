-- Motor de descuentos (DISENO-MEJORAS-13 §9). Aditiva.
ALTER TABLE "sales" ADD COLUMN "coupon_code" TEXT;
ALTER TABLE "sale_items" ADD COLUMN "discount_amount" REAL NOT NULL DEFAULT 0;
ALTER TABLE "sale_items" ADD COLUMN "discount_rule_id" INTEGER;

CREATE TABLE "discount_rules" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "name" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "kind" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  "scope" TEXT NOT NULL DEFAULT 'all',
  "scopeIds" TEXT NOT NULL DEFAULT '[]',
  "conditions" TEXT NOT NULL DEFAULT '{}',
  "autoApply" BOOLEAN NOT NULL DEFAULT true,
  "couponCode" TEXT,
  "maxDiscountAmount" REAL,
  "priority" INTEGER NOT NULL DEFAULT 0,
  "stackable" BOOLEAN NOT NULL DEFAULT true,
  "costGuard" TEXT,
  "createdById" INTEGER,
  "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" DATETIME NOT NULL
);
CREATE UNIQUE INDEX "discount_rules_couponCode_key" ON "discount_rules"("couponCode");
CREATE INDEX "discount_rules_active_priority_idx" ON "discount_rules"("active", "priority");

CREATE TABLE "sale_discounts" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "sale_id" INTEGER NOT NULL,
  "rule_id" INTEGER,
  "name" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "amount" REAL NOT NULL,
  "base" REAL NOT NULL DEFAULT 0,
  "scope_ref" TEXT NOT NULL DEFAULT '',
  "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sale_discounts_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "sale_discounts_sale_id_idx" ON "sale_discounts"("sale_id");
CREATE INDEX "sale_discounts_rule_id_idx" ON "sale_discounts"("rule_id");
