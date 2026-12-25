-- ADR-0001: identidad global de evento, receptor idempotente y mapa de IDs.
-- Migración aditiva: no elimina ni renombra columnas ni filas existentes.

-- 1) event_id en sync_log (nulable para compatibilidad con clientes <= 0.9.74).
ALTER TABLE "sync_log" ADD COLUMN "event_id" TEXT;

-- Rellena los eventos históricos con un UUID v4 determinista generado por SQLite
-- (mismo formato que crypto.randomUUID): la unicidad la garantiza el índice.
UPDATE "sync_log"
SET "event_id" = lower(
  hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' ||
  substr(hex(randomblob(2)), 2) || '-' ||
  substr('89ab', abs(random()) % 4 + 1, 1) || substr(hex(randomblob(2)), 2) || '-' ||
  hex(randomblob(6))
)
WHERE "event_id" IS NULL;

CREATE UNIQUE INDEX "sync_log_event_id_key" ON "sync_log"("event_id");
CREATE INDEX "sync_log_device_id_sync_version_idx" ON "sync_log"("device_id", "sync_version");

-- 2) Eventos remotos ya aplicados en este equipo (idempotencia por eventId).
CREATE TABLE IF NOT EXISTS "sync_applied_events" (
  "event_id" TEXT NOT NULL PRIMARY KEY,
  "device_id" TEXT NOT NULL,
  "entity" TEXT NOT NULL,
  "entity_id" INTEGER NOT NULL,
  "result" TEXT NOT NULL DEFAULT 'applied',
  "applied_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 3) Mapa de identidad global -> id local por entidad.
CREATE TABLE IF NOT EXISTS "sync_entity_map" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "entity" TEXT NOT NULL,
  "origin_device_id" TEXT NOT NULL,
  "origin_id" INTEGER NOT NULL,
  "local_id" INTEGER NOT NULL,
  "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "sync_entity_map_entity_origin_device_id_origin_id_key"
  ON "sync_entity_map"("entity", "origin_device_id", "origin_id");
CREATE INDEX "sync_entity_map_entity_local_id_idx" ON "sync_entity_map"("entity", "local_id");

-- 4) Clave de idempotencia del checkout en la venta.
ALTER TABLE "sales" ADD COLUMN "idempotency_key" TEXT;
CREATE UNIQUE INDEX "sales_idempotency_key_key" ON "sales"("idempotency_key");
