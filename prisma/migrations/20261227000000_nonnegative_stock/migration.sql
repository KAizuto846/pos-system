-- POLISH-01: el inventario no puede quedar negativo.
-- 1) Por cada producto con stock < 0 se registra en el libro (stock_movements)
--    un ajuste positivo que lleva la existencia a 0 (idempotente por clave).
-- 2) La caché products.stock se normaliza a 0.
-- Los lotes (product_batches) no se tocan; los negativos solo venían de ventas
-- permitidas sin existencia (política anterior D-01).

INSERT INTO "stock_movements" (
  "id", "product_id", "batch_id", "delta", "reason", "ref_type", "ref_id",
  "actor_id", "device_id", "idempotency_key", "created_at"
)
SELECT
  lower(hex(randomblob(16))),
  p."id",
  NULL,
  -p."stock",
  'Normalización de stock negativo a 0',
  'migracion',
  'nonnegative_stock',
  NULL,
  '',
  'migration:nonnegative-stock:' || p."id",
  CURRENT_TIMESTAMP
FROM "products" p
WHERE p."stock" < 0
  AND NOT EXISTS (
    SELECT 1 FROM "stock_movements" m
    WHERE m."idempotency_key" = 'migration:nonnegative-stock:' || p."id"
  );

UPDATE "products" SET "stock" = 0 WHERE "stock" < 0;
