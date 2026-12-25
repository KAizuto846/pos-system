// Prepara una base SQLite aislada para las pruebas E2E (E2E-01).
// Uso: DATABASE_URL=file:/abs/path/e2e.db node scripts/e2e-prepare.mjs
// Nunca toca prisma/dev.db: borra y crea SOLO el archivo indicado por DATABASE_URL.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dbUrl = process.env.DATABASE_URL || "";
if (!dbUrl.startsWith("file:")) {
  console.error("[e2e] DATABASE_URL debe ser file:<ruta>");
  process.exit(1);
}
const dbFile = dbUrl.slice("file:".length);
if (!dbFile.includes("tests/.tmp")) {
  console.error("[e2e] negativa de seguridad: la BD E2E debe vivir en tests/.tmp");
  process.exit(1);
}
fs.mkdirSync(path.dirname(dbFile), { recursive: true });
for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(dbFile + suffix, { force: true });

const prismaBin = path.join(root, "node_modules", ".bin", process.platform === "win32" ? "prisma.cmd" : "prisma");
const mig = spawnSync(prismaBin, ["migrate", "deploy"], {
  cwd: root,
  env: { ...process.env, DATABASE_URL: dbUrl },
  encoding: "utf8",
});
if (mig.status !== 0) {
  console.error(mig.stdout, mig.stderr);
  process.exit(1);
}

const { PrismaClient } = await import("@prisma/client");
const { hashSync } = await import("bcrypt-ts");
const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });

await prisma.user.create({
  data: {
    username: "e2e-admin",
    password: hashSync("e2e-password-123", 8),
    name: "Admin E2E",
    role: "ADMIN",
    active: true,
  },
});
await prisma.paymentMethod.create({ data: { name: "Efectivo", affectsCash: true, active: true } });
await prisma.product.create({
  data: { name: "Producto E2E", barcode: "7509999999991", price: 10, cost: 5, stock: 10, active: true },
});
await prisma.$disconnect();
console.log("[e2e] BD lista:", dbFile);
