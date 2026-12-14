-- Impuestos: redondeo configurable por regla (v0.9.24)
ALTER TABLE "tax_rules" ADD COLUMN "round_amount" BOOLEAN NOT NULL DEFAULT true;
