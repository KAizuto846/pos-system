-- Fase 0 de DISENO-MEJORAS-13: bus de eventos de dominio y reglas de notificación.
-- Migración aditiva: solo CREATE TABLE / CREATE INDEX.
CREATE TABLE IF NOT EXISTS "domain_events" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "payload" TEXT NOT NULL DEFAULT '{}',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" DATETIME,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT NOT NULL DEFAULT ''
);

-- Índice para el loop: pendientes (processed_at IS NULL) por antigüedad.
CREATE INDEX IF NOT EXISTS "domain_events_processed_at_idx" ON "domain_events"("processed_at");
CREATE INDEX IF NOT EXISTS "domain_events_name_created_at_idx" ON "domain_events"("name", "created_at");

CREATE TABLE IF NOT EXISTS "notification_rules" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "event" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'inapp',
    "target" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "notification_rules_event_channel_target_key" ON "notification_rules"("event", "channel", "target");
