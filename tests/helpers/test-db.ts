import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

// Base de datos de prueba aislada.
//
// Estrategia: una plantilla (tests/.tmp/template.db) se genera UNA vez con
// `prisma migrate deploy` sobre las migraciones reales del repositorio. Cada
// prueba recibe una copia en un directorio temporal propio, así nunca se toca
// prisma/dev.db ni datos reales y las pruebas son paralelizables.

export const REPO_ROOT = path.resolve(__dirname, "..", "..");
export const TEMPLATE_PATH = path.join(REPO_ROOT, "tests", ".tmp", "template.db");

function prismaBin(): string {
  // Se usa el CLI local del proyecto (node_modules/.bin) para no depender de npx.
  const bin = path.join(
    REPO_ROOT,
    "node_modules",
    ".bin",
    process.platform === "win32" ? "prisma.cmd" : "prisma"
  );
  return fs.existsSync(bin) ? bin : process.platform === "win32" ? "npx.cmd" : "npx";
}

function newestMigrationMtime(): number {
  const dir = path.join(REPO_ROOT, "prisma", "migrations");
  let newest = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const sql = path.join(dir, entry.name, "migration.sql");
    if (!fs.existsSync(sql)) continue;
    newest = Math.max(newest, fs.statSync(sql).mtimeMs);
  }
  return newest;
}

export function ensureTemplateDb(): string {
  fs.mkdirSync(path.dirname(TEMPLATE_PATH), { recursive: true });
  if (fs.existsSync(TEMPLATE_PATH)) {
    // La plantilla se regenera si hay una migración más nueva que ella
    // (antes quedaba obsoleta tras agregar migraciones).
    if (fs.statSync(TEMPLATE_PATH).mtimeMs >= newestMigrationMtime()) return TEMPLATE_PATH;
    fs.rmSync(TEMPLATE_PATH, { force: true });
  }

  const bin = prismaBin();
  const args = bin.endsWith("prisma") || bin.endsWith("prisma.cmd")
    ? ["migrate", "deploy"]
    : ["prisma", "migrate", "deploy"];

  execFileSync(bin, args, {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      DATABASE_URL: `file:${TEMPLATE_PATH}`,
      // Evita que Prisma CLI lea un .env con una ruta de producción.
      PRISMA_HIDE_UPDATE_MESSAGE: "1",
    },
    stdio: "pipe",
  });
  return TEMPLATE_PATH;
}

export interface TestDb {
  prisma: PrismaClient;
  url: string;
  file: string;
  dir: string;
  cleanup: () => Promise<void>;
}

/**
 * Crea una copia aislada de la plantilla migrada.
 * Llamar siempre `await db.cleanup()` en afterAll/afterEach.
 */
export function createTestDb(prefix = "helios-test"): TestDb {
  if (!fs.existsSync(TEMPLATE_PATH)) ensureTemplateDb();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`));
  const file = path.join(dir, "test.db");
  fs.copyFileSync(TEMPLATE_PATH, file);
  const url = `file:${file}`;
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  return {
    prisma,
    url,
    file,
    dir,
    cleanup: async () => {
      try {
        await prisma.$disconnect();
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}

/** Datos sintéticos mínimos para una venta (nunca datos reales). */
export async function seedBasicCatalog(prisma: PrismaClient) {
  const user = await prisma.user.create({
    data: {
      username: "cajero-prueba",
      password: "hash-sintetico-no-usado-en-login",
      name: "Cajero Prueba",
      role: "CASHIER",
    },
  });
  const admin = await prisma.user.create({
    data: {
      username: "admin-prueba",
      password: "hash-sintetico-no-usado-en-login",
      name: "Admin Prueba",
      role: "ADMIN",
    },
  });
  const paymentMethod = await prisma.paymentMethod.create({
    data: { name: "Efectivo", affectsCash: true, active: true },
  });
  const cardMethod = await prisma.paymentMethod.create({
    data: { name: "Tarjeta", affectsCash: false, active: true },
  });
  const department = await prisma.department.create({ data: { name: "Abarrotes" } });
  const supplier = await prisma.supplier.create({ data: { name: "Proveedor Prueba" } });
  const product = await prisma.product.create({
    data: {
      name: "Producto Prueba",
      barcode: "7500000000017",
      price: 10,
      cost: 6,
      stock: 20,
      minStock: 3,
      departmentId: department.id,
      supplierId: supplier.id,
    },
  });
  const product2 = await prisma.product.create({
    data: {
      name: "Producto Prueba 2",
      barcode: "7500000000024",
      price: 25.5,
      cost: 15,
      stock: 5,
      departmentId: department.id,
    },
  });
  // Apertura del libro (ADR-0002): sum(delta) === Product.stock.
  await prisma.stockMovement.createMany({
    data: [
      { id: randomUUID(), productId: product.id, delta: 20, reason: "APERTURA", refType: "apertura", idempotencyKey: `apertura-${product.id}` },
      { id: randomUUID(), productId: product2.id, delta: 5, reason: "APERTURA", refType: "apertura", idempotencyKey: `apertura-${product2.id}` },
    ],
  });
  return { user, admin, paymentMethod, cardMethod, department, supplier, product, product2 };
}
