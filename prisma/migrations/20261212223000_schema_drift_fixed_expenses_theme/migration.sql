-- Drift entre schema.prisma y las migraciones: la BD nueva quedaba sin
-- users.theme (rompía login y registro con P2022), sin sale_items.unit_cost,
-- sin columnas de arqueo en shift_reports y sin fixed_expenses.
-- Todo es aditivo: no toca datos existentes.

ALTER TABLE "users" ADD COLUMN "theme" TEXT NOT NULL DEFAULT 'light';

ALTER TABLE "sale_items" ADD COLUMN "unit_cost" REAL NOT NULL DEFAULT 0;

ALTER TABLE "shift_reports" ADD COLUMN "opening_amount" REAL NOT NULL DEFAULT 0;
ALTER TABLE "shift_reports" ADD COLUMN "cash_delivered" REAL;
ALTER TABLE "shift_reports" ADD COLUMN "cash_left" REAL;

CREATE TABLE "fixed_expenses" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "amount" REAL NOT NULL,
    "payment_day" INTEGER NOT NULL DEFAULT 1,
    "frequency" TEXT NOT NULL DEFAULT 'MONTHLY',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "user_id" INTEGER NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "fixed_expenses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
