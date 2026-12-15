-- Automatizaciones de pedidos (DISENO-MEJORAS-13 §4). Aditiva.
ALTER TABLE "supplier_orders" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE "supplier_orders" ADD COLUMN "automation_id" INTEGER;

CREATE TABLE "order_automations" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "name" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "supplierIds" TEXT NOT NULL DEFAULT '[]',
  "trigger" TEXT NOT NULL DEFAULT 'low_stock',
  "schedule" TEXT NOT NULL DEFAULT '{}',
  "config" TEXT NOT NULL DEFAULT '{}',
  "last_run_at" DATETIME,
  "last_run_key" TEXT,
  "createdById" INTEGER,
  "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" DATETIME NOT NULL
);
CREATE INDEX "order_automations_active_idx" ON "order_automations"("active");

CREATE TABLE "order_automation_runs" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "automation_id" INTEGER NOT NULL,
  "run_key" TEXT NOT NULL,
  "triggered_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "trigger_ref" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'ok',
  "order_id" INTEGER,
  "summary" TEXT NOT NULL DEFAULT '{}',
  "error" TEXT NOT NULL DEFAULT '',
  "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "order_automation_runs_automation_id_fkey" FOREIGN KEY ("automation_id") REFERENCES "order_automations" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "order_automation_runs_run_key_key" ON "order_automation_runs"("run_key");
CREATE INDEX "order_automation_runs_automation_id_triggered_at_idx" ON "order_automation_runs"("automation_id", "triggered_at");
