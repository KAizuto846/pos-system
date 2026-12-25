import { ensureTemplateDb } from "./test-db";

// Se ejecuta una vez antes de todos los archivos de prueba (BOOT-01).
// Crea tests/.tmp/template.db aplicando las migraciones reales de Prisma.
export default function globalSetup() {
  ensureTemplateDb();
}
