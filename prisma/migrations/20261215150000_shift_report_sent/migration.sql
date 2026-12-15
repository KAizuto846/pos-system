-- Resumen de cierre de turno enviado (DISENO-MEJORAS-13 §6). Aditiva.
ALTER TABLE "shift_reports" ADD COLUMN "sent_channels" TEXT NOT NULL DEFAULT '';
ALTER TABLE "shift_reports" ADD COLUMN "sent_at" DATETIME;
