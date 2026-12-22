-- DeliveryNotice.order_id pasa a nullable: avisos de llegada que no vienen de
-- un pedido recibido (llegada directa de stock). Reconstrucción de tabla (SQLite).
PRAGMA foreign_keys=OFF;
DROP TABLE IF EXISTS "new_delivery_notices";
CREATE TABLE "new_delivery_notices" (
 "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
 "order_id" INTEGER,
 "customer_id" INTEGER NOT NULL,
 "items" TEXT NOT NULL DEFAULT '[]',
 "status" TEXT NOT NULL DEFAULT 'pending',
 "channel" TEXT NOT NULL DEFAULT '',
 "sent_at" DATETIME,
 "confirmed_by" INTEGER,
 "confirmed_at" DATETIME,
 "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "delivery_notices_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "supplier_orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "delivery_notices_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_delivery_notices" ("id","order_id","customer_id","items","status","channel","sent_at","confirmed_by","confirmed_at","created_at")
SELECT "id","order_id","customer_id","items","status","channel","sent_at","confirmed_by","confirmed_at","created_at" FROM "delivery_notices";
DROP TABLE "delivery_notices";
ALTER TABLE "new_delivery_notices" RENAME TO "delivery_notices";
CREATE INDEX IF NOT EXISTS "delivery_notices_status_idx" ON "delivery_notices"("status");
CREATE INDEX IF NOT EXISTS "delivery_notices_customer_id_idx" ON "delivery_notices"("customer_id");
CREATE INDEX IF NOT EXISTS "delivery_notices_order_id_idx" ON "delivery_notices"("order_id");
PRAGMA foreign_keys=ON;
