-- AlterTable: avatar de usuario
ALTER TABLE "users" ADD COLUMN "avatar" TEXT;

-- AlterTable: frecuencia de proveedores
ALTER TABLE "suppliers" ADD COLUMN "frequency_type" TEXT NOT NULL DEFAULT 'none';
ALTER TABLE "suppliers" ADD COLUMN "frequency_days" INTEGER;
ALTER TABLE "suppliers" ADD COLUMN "frequency_dates" TEXT;
ALTER TABLE "suppliers" ADD COLUMN "frequency_note" TEXT;

-- CreateTable: eventos del calendario compartido
CREATE TABLE "calendar_events" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "date" DATETIME NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'reminder',
    "created_by_id" INTEGER NOT NULL,
    "assigned_to_id" INTEGER,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "supplier_id" INTEGER,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "calendar_events_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "calendar_events_assigned_to_id_fkey" FOREIGN KEY ("assigned_to_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "calendar_events_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "calendar_events_date_idx" ON "calendar_events"("date");
CREATE INDEX "calendar_events_assigned_to_id_idx" ON "calendar_events"("assigned_to_id");
