-- inicio de caja obligatorio: marca cuando el usuario abrio caja por ultima vez
-- La puerta (GET /api/cash-opening) exige apertura si es NULL o si pasaron
-- las horas configuradas (AppSetting cashOpenRequiredHours, default 12).
-- AlterTable
ALTER TABLE "users" ADD COLUMN "last_cash_opening" DATETIME;
