-- Movimientos de inventario append-only (punto 1). Solo CREATE, sin DROP.

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "product_id" INTEGER NOT NULL,
    "batch_id" INTEGER,
    "delta" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "ref_type" TEXT,
    "ref_id" TEXT,
    "actor_id" INTEGER,
    "device_id" TEXT NOT NULL DEFAULT '',
    "idempotency_key" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "stock_movements_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_idempotency_key_key" ON "stock_movements"("idempotency_key");

-- CreateIndex
CREATE INDEX "stock_movements_product_id_idx" ON "stock_movements"("product_id");

-- CreateIndex
CREATE INDEX "stock_movements_batch_id_idx" ON "stock_movements"("batch_id");

-- CreateIndex
CREATE INDEX "stock_movements_ref_type_ref_id_idx" ON "stock_movements"("ref_type", "ref_id");

-- Saldo inicial: el stock que ya existía pasa a un movimiento APERTURA, para que
-- la suma de movimientos coincida con products.stock. INSERT OR IGNORE lo hace
-- idempotente (idempotency_key único).
INSERT OR IGNORE INTO "stock_movements" ("id", "product_id", "delta", "reason", "idempotency_key", "created_at")
SELECT lower(hex(randomblob(16))), "id", "stock", 'APERTURA', 'apertura-' || "id", CURRENT_TIMESTAMP
FROM "products" WHERE "stock" <> 0;
