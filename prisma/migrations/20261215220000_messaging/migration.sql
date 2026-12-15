-- Consentimiento de marketing (§7.2), avisos de llegada por WhatsApp (§7.3) y
-- ventana de mensajes/campañas (§8.2). Todas aditivas.
ALTER TABLE "customers" ADD COLUMN "marketing_opt_in" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "customers" ADD COLUMN "marketing_opt_in_at" DATETIME;
ALTER TABLE "customers" ADD COLUMN "marketing_opt_in_source" TEXT NOT NULL DEFAULT '';
ALTER TABLE "customers" ADD COLUMN "marketing_opt_out_at" DATETIME;
ALTER TABLE "customers" ADD COLUMN "whatsapp_verified_at" DATETIME;
ALTER TABLE "delivery_notices" ADD COLUMN "channel" TEXT NOT NULL DEFAULT '';
ALTER TABLE "delivery_notices" ADD COLUMN "sent_at" DATETIME;
ALTER TABLE "sales" ADD COLUMN "campaign_id" INTEGER;

CREATE TABLE "message_templates" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "name" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'promo',
  "body" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" DATETIME NOT NULL
);

CREATE TABLE "campaigns" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "name" TEXT NOT NULL,
  "goal" TEXT NOT NULL DEFAULT 'dar_a_conocer',
  "status" TEXT NOT NULL DEFAULT 'draft',
  "channel" TEXT NOT NULL DEFAULT 'whatsapp',
  "segment" TEXT NOT NULL DEFAULT '{}',
  "template_id" INTEGER,
  "body" TEXT NOT NULL DEFAULT '',
  "media_path" TEXT NOT NULL DEFAULT '',
  "send_from" TEXT NOT NULL DEFAULT '09:00',
  "send_to" TEXT NOT NULL DEFAULT '20:00',
  "daily_cap" INTEGER NOT NULL DEFAULT 50,
  "scheduled_at" DATETIME,
  "started_at" DATETIME,
  "finished_at" DATETIME,
  "stats" TEXT NOT NULL DEFAULT '{}',
  "created_by_id" INTEGER,
  "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" DATETIME NOT NULL
);
CREATE INDEX "campaigns_status_idx" ON "campaigns"("status");

CREATE TABLE "campaign_recipients" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "campaign_id" INTEGER NOT NULL,
  "customer_id" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "message_id" INTEGER,
  "sent_at" DATETIME,
  "error" TEXT NOT NULL DEFAULT '',
  "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "campaign_recipients_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "campaign_recipients_campaign_id_customer_id_key" ON "campaign_recipients"("campaign_id", "customer_id");
CREATE INDEX "campaign_recipients_status_idx" ON "campaign_recipients"("status");

CREATE TABLE "message_logs" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "channel" TEXT NOT NULL,
  "direction" TEXT NOT NULL DEFAULT 'out',
  "phone_masked" TEXT NOT NULL DEFAULT '',
  "text" TEXT NOT NULL DEFAULT '',
  "template_id" INTEGER,
  "campaign_id" INTEGER,
  "result" TEXT NOT NULL DEFAULT 'ok',
  "provider_message_id" TEXT NOT NULL DEFAULT '',
  "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "message_logs_created_at_idx" ON "message_logs"("created_at");
CREATE INDEX "message_logs_campaign_id_idx" ON "message_logs"("campaign_id");
