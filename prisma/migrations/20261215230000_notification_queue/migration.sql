-- Cola de avisos de WhatsApp con reintento (24 h). Aditiva.
CREATE TABLE "notification_queue" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "event" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "last_error" TEXT NOT NULL DEFAULT '',
  "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" DATETIME NOT NULL,
  "sent_at" DATETIME
);
CREATE INDEX "notification_queue_sent_at_expires_at_idx" ON "notification_queue"("sent_at", "expires_at");
