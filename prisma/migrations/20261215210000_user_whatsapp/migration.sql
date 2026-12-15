-- Número de WhatsApp vinculado a un usuario del POS (§5.2.5). Aditiva.
ALTER TABLE "users" ADD COLUMN "whatsapp_phone" TEXT;
CREATE UNIQUE INDEX "users_whatsapp_phone_key" ON "users"("whatsapp_phone");
