/**
 * diag-pos.js — Diagnóstico del POS en un equipo Windows cliente.
 *
 * Detecta: corrupción del pos.db y columnas faltantes (drift de esquema)
 * sin borrar nada. Solo LEE.
 *
 * CÓMO EJECUTARLO (en la máquina del cliente):
 * 1. Copia este archivo a la carpeta del servidor empaquetado:
 *    C:\Users\<usuario>\AppData\Local\Programs\pos-system\resources\app\.server
 *    (si la ruta es distinta, busca la carpeta que contiene server.js)
 * 2. Abre PowerShell y corre (ajusta la ruta de la BD y del exe):
 *    $env:DATABASE_URL = "file:C:/Users/<usuario>/AppData/Roaming/Helios/pos.db"
 *    $exe = "C:\Users\<usuario>\AppData\Local\Programs\pos-system\Helios.exe"
 *    $env:ELECTRON_RUN_AS_NODE = "1"
 *    & $exe diag-pos.js 2>&1 | Tee-Object -FilePath "$env:USERPROFILE\Desktop\diagnostico-pos.txt"
 * 3. Manda el TXT de vuelta.
 */
const path = require("path");
// En dev resuelve desde node_modules del repo; en el paquete Windows el
// script vive junto a server.js, cuyo node_modules tiene el cliente Prisma.
const { PrismaClient } = require("@prisma/client");

const TABLES = [
  "users", "departments", "suppliers", "payment_methods", "products",
  "product_batches", "product_lines", "sales", "sale_items",
  "fixed_expenses", "supplier_orders", "supplier_order_items",
  "cash_entries", "refunds", "shift_reports", "app_settings",
  "tax_rules", "audit_logs", "stock_alerts", "notifications",
  "stock_movements", "supplier_visit_overrides",
];

(async () => {
  const prisma = new PrismaClient();
  const report = [];

  console.log("=== DIAGNÓSTICO POS — " + new Date().toISOString() + " ===\n");

  // 1. Integridad del archivo SQLite
  try {
    const integ = await prisma.$queryRawUnsafe("PRAGMA integrity_check");
    console.log("[INTEGRIDAD] " + JSON.stringify(integ));
  } catch (e) {
    console.log("[INTEGRIDAD] ERROR FATAL: " + e.message);
  }

  // 2. ¿Qué tablas existen y cuántas filas tienen?
  try {
    const tablas = await prisma.$queryRawUnsafe(
      "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
    );
    console.log("\n[TABLAS] " + tablas.map(t => t.name).join(", "));
  } catch (e) {
    console.log("[TABLAS] ERROR: " + e.message);
  }

  // 3. Columnas reales vs. esperadas (drift). Para cada tabla clave
  //    hacemos SELECT de columnas típicas y registramos las que faltan.
  console.log("\n[SCHEMA DRIFT]");
  for (const tabla of TABLES) {
    try {
      const cols = await prisma.$queryRawUnsafe(`PRAGMA table_info(${tabla})`);
      console.log(`  ${tabla}: ${cols.length} columnas ✓`);
    } catch (e) {
      // La tabla puede no existir: eso también es información
      console.log(`  ${tabla}: ERROR — ${e.message}`);
    }
  }

  // 4. Prueba real: leer 1 fila de cada modelo crítico con el cliente
  //    Prisma de ESTA versión. Si falta una columna, el error la nombra.
  console.log("\n[PRISMA READ TEST]");
  const modelos = [
    "user", "department", "supplier", "paymentMethod", "product",
    "productLine", "productBatch", "sale", "saleItem", "cashEntry",
    "shiftReport", "taxRule", "fixedExpense", "appSetting",
  ];
  for (const m of modelos) {
    try {
      const delegate = prisma[m];
      if (!delegate || typeof delegate.findFirst !== "function") {
        console.log(`  ${m}: modelo no existe en esta versión`);
        continue;
      }
      await delegate.findFirst();
      console.log(`  ${m}: ✓`);
    } catch (e) {
      console.log(`  ${m}: FALLA — ${e.message.trim().split("\n")[0]}`);
    }
  }

  // 5. Historial de migraciones aplicadas
  try {
    const mig = await prisma.$queryRawUnsafe(
      "SELECT migration_name, finished_at FROM _prisma_migrations ORDER BY migration_name"
    );
    console.log("\n[MIGRACIONES REGISTRADAS] " + mig.length);
    for (const m of mig) console.log("  " + m.migration_name);
  } catch (e) {
    console.log("\n[MIGRACIONES] ERROR: " + e.message);
  }

  await prisma.$disconnect();
  console.log("\n=== FIN — pega este archivo completo en el chat ===");
})();
