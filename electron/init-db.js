/**
 * DB initializer — runs at every launch (before the Next server starts).
 *
 * Reglas de oro:
 *  1. NUNCA destruir datos de una BD existente. Las migraciones históricas
 *     incluyen DROP TABLE/RENAME (patrón de reconstrucción de SQLite); si se
 *     reaplicaran sobre una BD ya migrada, borrarían tablas con información.
 *  2. El registro de migraciones es propio (`app_schema_migrations`), no
 *     depende del esquema de `_prisma_migrations` (Prisma e init-db usan
 *     columnas distintas y eso hacía fallar el INSERT y reaplicar todo).
 *  3. BD nueva → se ejecutan las migraciones tal cual (crean el esquema).
 *     BD existente → solo se reconcilia: ADD COLUMN faltante, CREATE TABLE
 *     IF NOT EXISTS y CREATE INDEX IF NOT EXISTS. Nada de DROP/DELETE.
 */
const path = require('path');
const fs = require('fs');

function findServerDir() {
  const candidates = [
    path.join(__dirname, '..', 'standalone'),
    path.join(__dirname, '..', '..', 'standalone'),
    path.join(__dirname, '..', '.next', 'standalone'),
    path.join(process.resourcesPath || '', 'standalone'),
  ];
  for (const c of candidates) {
    if (c && fs.existsSync(path.join(c, 'server.js'))) return c;
  }
  return candidates[0];
}

const SERVER_DIR = process.argv[3] || findServerDir();

if (!fs.existsSync(path.join(SERVER_DIR, 'server.js'))) {
  console.error('[init-db] No se encontró el servidor standalone. Probado:', SERVER_DIR);
  process.exit(1);
}

function splitStatements(sql) {
  // Quitar comentarios de línea ANTES de partir por ';': si no, la primera
  // sentencia de cada migración (la que lleva el comentario encima) se perdía.
  const cleaned = sql
    .split('\n')
    .map((line) => {
      const t = line.trim();
      return t.startsWith('--') || t.startsWith('//') ? '' : line;
    })
    .join('\n');
  return cleaned
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** Migraciones históricas que reconstruyen tablas: se filtran por sentencia. */

async function initDB(dbUrl) {
  const { PrismaClient } = require(path.join(SERVER_DIR, 'node_modules', '@prisma', 'client'));
  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });

  let failed = 0;

  async function exec(stmt, { optional = false } = {}) {
    try {
      await prisma.$queryRawUnsafe(stmt);
      return true;
    } catch (e) {
      const msg = String(e && e.message ? e.message : e);
      const harmless =
        /duplicate column name/i.test(msg) ||
        /already exists/i.test(msg) ||
        /no such table/i.test(msg) ||
        /no such column/i.test(msg);
      if (harmless || optional) {
        return false;
      }
      failed++;
      console.error('[init-db] ERROR:', msg.split('\n').filter(Boolean).slice(-2).join(' '), '| SQL:', stmt.slice(0, 120));
      return false;
    }
  }

  async function tableExists(name) {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT name FROM sqlite_master WHERE type='table' AND name='${name}'`
    );
    return Array.isArray(rows) && rows.length > 0;
  }

  async function columnsOf(table) {
    try {
      const rows = await prisma.$queryRawUnsafe(`PRAGMA table_info("${table}")`);
      return new Set((rows || []).map((r) => r.name));
    } catch {
      return new Set();
    }
  }

  try {
    const isFresh = !(await tableExists('users'));

    // Registro propio de migraciones aplicadas (independiente de Prisma).
    await exec(
      `CREATE TABLE IF NOT EXISTS "app_schema_migrations" ("name" TEXT NOT NULL PRIMARY KEY, "applied_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)`
    );

    const appliedRows = await prisma.$queryRawUnsafe(`SELECT name FROM app_schema_migrations`);
    const applied = new Set((appliedRows || []).map((r) => r.name));

    // Compatibilidad: si la BD ya tenía historial de Prisma, se toma como
    // referencia para no repetir trabajo (solo lectura, nunca se escribe ahí).
    if (await tableExists('_prisma_migrations')) {
      try {
        const cols = await columnsOf('_prisma_migrations');
        const col = cols.has('migration_name') ? 'migration_name' : 'id';
        const rows = await prisma.$queryRawUnsafe(`SELECT "${col}" AS name FROM "_prisma_migrations"`);
        for (const r of rows || []) if (typeof r.name === 'string' && /^\d{8,}/.test(r.name)) applied.add(r.name);
      } catch {
        /* historial ilegible: se ignora, la reconciliación es idempotente */
      }
    }

    const migrationDir = path.join(SERVER_DIR, 'prisma', 'migrations');
    if (!fs.existsSync(migrationDir)) {
      console.error('[init-db] No existe prisma/migrations en', migrationDir);
      return false;
    }
    const all = fs
      .readdirSync(migrationDir)
      .filter((f) => f !== 'migration_lock.toml' && !f.startsWith('.'))
      .sort();

    let appliedNow = 0;
    let failedNow = 0;
    for (const mig of all) {
      if (applied.has(mig)) continue;
      const sqlFile = path.join(migrationDir, mig, 'migration.sql');
      if (!fs.existsSync(sqlFile)) continue;
      const sql = fs.readFileSync(sqlFile, 'utf8');
      const failedBefore = failed;

      if (isFresh) {
        for (const stmt of splitStatements(sql)) await exec(stmt);
      } else {
        // ── Reconciliación no destructiva: se ejecuta solo lo que agrega ──
        {
          for (const raw of splitStatements(sql)) {
            const stmt = raw.replace(/\s+/g, ' ').trim();

            const addCol = stmt.match(/^ALTER TABLE "([^"]+)" ADD COLUMN "([^"]+)"/i);
            if (addCol) {
              const [, table, column] = addCol;
              if (!(await tableExists(table))) continue;
              const cols = await columnsOf(table);
              if (cols.has(column)) continue;
              await exec(stmt);
              continue;
            }

            const createTable = stmt.match(/^CREATE TABLE (?!IF NOT EXISTS)"?([\w]+)"?/i);
            if (createTable) {
              const name = createTable[1];
              if (/^new_|^_new_/i.test(name)) continue; // tablas temporales de rebuild
              await exec(stmt.replace(/^CREATE TABLE\s+/i, 'CREATE TABLE IF NOT EXISTS '));
              continue;
            }

            if (/^CREATE (UNIQUE )?INDEX/i.test(stmt)) {
              await exec(stmt.replace(/^CREATE (UNIQUE )?INDEX\s+/i, 'CREATE $1INDEX IF NOT EXISTS '));
              continue;
            }

            if (/^UPDATE\s/i.test(stmt)) {
              await exec(stmt, { optional: true });
              continue;
            }

            // DROP / DELETE / INSERT..SELECT / PRAGMA / RENAME → no tocar datos
          }
        }
      }

      // Solo se registra como aplicada si TODAS sus sentencias corrieron bien.
      // Si algo falló (bloqueo, disco lleno, columna nueva), queda pendiente
      // para reintentarse en el siguiente arranque: antes se marcaba igual y
      // la columna faltante no se agregaba nunca más.
      if (failed === failedBefore) {
        await exec(
          `INSERT OR IGNORE INTO app_schema_migrations (name) VALUES ('${mig.replace(/'/g, "''")}')`
        );
        appliedNow++;
      } else {
        failedNow++;
        console.error('[init-db] Migración pendiente (se reintentará):', mig);
      }
    }

    // Verificación final: las columnas que usa la app deben existir. Si alguna
    // falta (por un arranque anterior que falló o registró de más), se repara
    // aquí mismo: es aditivo y no toca datos.
    const repairs = [
      ["users", "theme", `ALTER TABLE "users" ADD COLUMN "theme" TEXT NOT NULL DEFAULT 'light'`],
      ["users", "avatar", `ALTER TABLE "users" ADD COLUMN "avatar" TEXT`],
      ["sale_items", "unit_cost", `ALTER TABLE "sale_items" ADD COLUMN "unit_cost" REAL NOT NULL DEFAULT 0`],
      ["sales", "tax_amount", `ALTER TABLE "sales" ADD COLUMN "tax_amount" REAL NOT NULL DEFAULT 0`],
      ["sales", "tax_percentage", `ALTER TABLE "sales" ADD COLUMN "tax_percentage" REAL NOT NULL DEFAULT 0`],
      ["shift_reports", "total_tax", `ALTER TABLE "shift_reports" ADD COLUMN "total_tax" REAL NOT NULL DEFAULT 0`],
      ["shift_reports", "opening_amount", `ALTER TABLE "shift_reports" ADD COLUMN "opening_amount" REAL NOT NULL DEFAULT 0`],
      ["shift_reports", "cash_delivered", `ALTER TABLE "shift_reports" ADD COLUMN "cash_delivered" REAL`],
      ["shift_reports", "cash_left", `ALTER TABLE "shift_reports" ADD COLUMN "cash_left" REAL`],
      ["tax_rules", "sort_order", `ALTER TABLE "tax_rules" ADD COLUMN "sort_order" INTEGER NOT NULL DEFAULT 0`],
      ["suppliers", "frequency_anchor_date", `ALTER TABLE "suppliers" ADD COLUMN "frequency_anchor_date" DATETIME`],
    ];
    for (const [table, column, ddl] of repairs) {
      if (!(await tableExists(table))) continue;
      const cols = await columnsOf(table);
      if (cols.has(column)) continue;
      console.log(`[init-db] Reparando columna faltante ${table}.${column}`);
      await exec(ddl);
    }
    if (!(await tableExists("fixed_expenses"))) {
      console.log("[init-db] Reparando tabla faltante fixed_expenses");
      await exec(`CREATE TABLE IF NOT EXISTS "fixed_expenses" ("id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, "name" TEXT NOT NULL, "amount" REAL NOT NULL, "payment_day" INTEGER NOT NULL DEFAULT 1, "frequency" TEXT NOT NULL DEFAULT 'MONTHLY', "active" BOOLEAN NOT NULL DEFAULT true, "user_id" INTEGER NOT NULL, "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
    }

    const required = [
      ['suppliers', 'frequency_anchor_date'],
      ['suppliers', 'frequency_type'],
      ['sales', 'tax_amount'],
      ['sales', 'tax_percentage'],
      ['shift_reports', 'total_tax'],
      ['tax_rules', 'sort_order'],
      ['users', 'avatar'],
    ];
    const missing = [];
    for (const [table, column] of required) {
      if (!(await tableExists(table))) continue;
      const cols = await columnsOf(table);
      if (!cols.has(column)) missing.push(`${table}.${column}`);
    }

    console.log(
      `[init-db] ${isFresh ? 'BD nueva' : 'BD existente'} · migraciones aplicadas ahora: ${appliedNow} · errores: ${failed}` +
        (missing.length ? ` · FALTAN: ${missing.join(', ')}` : ' · esquema completo')
    );

    if (missing.length) {
      console.error('[init-db] El esquema quedó incompleto:', missing.join(', '));
      return false;
    }
    return failed === 0;
  } catch (e) {
    console.error('[init-db] Error fatal:', e && e.message ? e.message : e);
    return false;
  } finally {
    try { await prisma.$disconnect(); } catch {}
  }
}

module.exports = { initDB };

if (require.main === module) {
  const dbUrl = process.argv[2] || 'file:./prisma/dev.db';
  initDB(dbUrl).then((ok) => process.exit(ok ? 0 : 1));
}
