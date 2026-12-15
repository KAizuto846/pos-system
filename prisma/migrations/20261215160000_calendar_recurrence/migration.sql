-- Recurrencia y ocurrencias del calendario (DISENO-MEJORAS-13 §3). Aditiva.
ALTER TABLE "calendar_events" ADD COLUMN "recurrence_kind" TEXT NOT NULL DEFAULT 'none';
ALTER TABLE "calendar_events" ADD COLUMN "recurrence_interval" INTEGER;
ALTER TABLE "calendar_events" ADD COLUMN "recurrence_weekday" INTEGER;
ALTER TABLE "calendar_events" ADD COLUMN "recurrence_day_of_month" INTEGER;
ALTER TABLE "calendar_events" ADD COLUMN "recurrence_until" DATETIME;
ALTER TABLE "calendar_events" ADD COLUMN "series_id" INTEGER;
ALTER TABLE "calendar_events" ADD COLUMN "notify_until_done" BOOLEAN NOT NULL DEFAULT 1;
ALTER TABLE "calendar_events" ADD COLUMN "notify_channels" TEXT NOT NULL DEFAULT 'inapp';
ALTER TABLE "calendar_events" ADD COLUMN "completed_at" DATETIME;

CREATE TABLE "calendar_occurrences" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "event_id" INTEGER NOT NULL,
  "scheduled_at" DATETIME NOT NULL,
  "original_scheduled_at" DATETIME NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "completed_at" DATETIME,
  "completed_by_id" INTEGER,
  "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "calendar_occurrences_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "calendar_events" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "calendar_occurrences_event_id_original_scheduled_at_key" ON "calendar_occurrences"("event_id", "original_scheduled_at");
CREATE INDEX "calendar_occurrences_scheduled_at_idx" ON "calendar_occurrences"("scheduled_at");
CREATE INDEX "calendar_occurrences_status_scheduled_at_idx" ON "calendar_occurrences"("status", "scheduled_at");
