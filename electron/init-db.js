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
     // En BD fresh las migraciones se aplican una sola vez según el registro.
     // En BD existente NO se salta ninguna: la reconciliación es idempotente
     // (ADD COLUMN solo si falta, CREATE TABLE/INDEX IF NOT EXISTS). Fiarse del
     // historial aquí es lo que dejó tablas enteras sin crear (P2021) cuando una
     // BD vieja tenía la migración registrada pero su CREATE falló (split por ';'
     // con comentarios encima) o simplemente `db push` nunca la corrió.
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

            const createTable = stmt.match(/^CREATE TABLE (?:IF NOT EXISTS\s+)?"?([\w]+)"?/i);
            if (createTable) {
            const name = createTable[1];
            if (/^new_|^_new_/i.test(name)) continue; // tablas temporales de rebuild
            // Las migraciones nuevas usan CREATE TABLE IF NOT EXISTS: el filtro
            // anterior (regex con (?!IF NOT EXISTS)) las ignoraba en BD existente y
            // la tabla nunca se creaba. Si ya existe no se toca; si falta, se crea.
            if (await tableExists(name)) continue;
            const withIf = /^CREATE TABLE IF NOT EXISTS/i.test(stmt)
            ? stmt
            : stmt.replace(/^CREATE TABLE\s+/i, 'CREATE TABLE IF NOT EXISTS ');
            await exec(withIf);
            continue;
            }

            if (/^CREATE (UNIQUE )?INDEX/i.test(stmt)) {
              // No duplicar "IF NOT EXISTS": las migraciones nuevas ya lo traen y el
              // reemplazo a ciegas producía "CREATE INDEX IF NOT EXISTS IF NOT EXISTS",
              // un error de sintaxis que dejaba la migración pendiente y el arranque
              // marcado como fallido (diálogo "No se pudo preparar la base de datos").
              const withIf = /^CREATE (UNIQUE )?INDEX\s+IF NOT EXISTS/i.test(stmt)
                ? stmt
                : stmt.replace(/^CREATE (UNIQUE )?INDEX\s+/i, 'CREATE $1INDEX IF NOT EXISTS ');
              await exec(withIf);
              continue;
            }

            if (/^UPDATE\s/i.test(stmt)) {
              await exec(stmt, { optional: true });
              continue;
            }

            // Excepción acotada: el saldo inicial de movimientos de inventario es
            // aditivo e idempotente (INSERT OR IGNORE + clave 'apertura-<id>').
            // Sin esto, una BD actualizada arranca con stock en products pero sin
            // movimientos, y la conciliación reportaría DRIFT falso.
            if (/^INSERT OR IGNORE INTO "stock_movements"/i.test(stmt)) {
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
       const isNew = !applied.has(mig);
       if (isNew) {
        await exec(
         `INSERT OR IGNORE INTO app_schema_migrations (name) VALUES ('${mig.replace(/'/g, "''")}')`
        );
       }
       // "procesadas ahora" = migraciones cuyo SQL corrió en este arranque. En BD
       // existente se reconcilian TODAS aunque ya estuvieran registradas; el
       // registro (app_schema_migrations) solo es la bitácora de lo visto.
       appliedNow++;
      } else {
        failedNow++;
        console.error('[init-db] Migración pendiente (se reintentará):', mig);
      }
    }

    // Verificación final: las columnas que usa la app deben existir. Si alguna
    // falta (por un arranque anterior que falló o registró de más), se repara
    // aquí mismo: es aditivo y no toca datos.
    // Reconciliación genérica contra el esquema real del cliente Prisma:
    // cualquier columna escalar que falte en una tabla existente se agrega.
    // Cubre bases creadas con `db push` en versiones viejas, a las que una
    // migración con CREATE TABLE IF NOT EXISTS no les agrega columnas.
    try {
      const dmmf = require(path.join(SERVER_DIR, 'node_modules', '@prisma', 'client')).Prisma.dmmf;
      const sqlType = (t) => {
        switch (t) {
          case "String": return "TEXT";
          case "Int": case "BigInt": return "INTEGER";
          case "Float": case "Decimal": return "REAL";
          case "Boolean": return "BOOLEAN";
          case "DateTime": return "DATETIME";
          case "Json": return "TEXT";
          case "Bytes": return "BLOB";
          default: return "TEXT";
        }
      };
      const defaultFor = (field) => {
       const d = field.default;
       if (d === undefined || d === null) {
        const literal = { String: "''", Int: "0", BigInt: "0", Float: "0", Decimal: "0", Boolean: "false", Json: "'{}'" }[field.type];
        return literal === undefined ? null : { sql: literal, required: true };
       }
       if (typeof d === "object") {
        // SQLite no permite CURRENT_TIMESTAMP como default en un ALTER TABLE ADD
        // COLUMN: "Cannot add a column with non-constant default". Se agrega
        // nullable para no romper filas existentes; Prisma la llena al escribir.
        if (d.name === "now") return null;
          if (Array.isArray(d.args) && typeof d.args[0] === "string") {
            return { sql: `'${d.args[0].replace(/'/g, "''")}'`, required: true };
          }
          if (Array.isArray(d.args) && d.args.length > 0) {
            return { sql: String(d.args[0]), required: true };
          }
          return null;
        }
        if (typeof d === "string") return { sql: `'${d.replace(/'/g, "''")}'`, required: true };
        if (typeof d === "number") return { sql: String(d), required: true };
        if (typeof d === "boolean") return { sql: d ? "true" : "false", required: true };
        return null;
      };

      let repaired = 0;
      for (const model of dmmf.datamodel.models) {
        const table = model.dbName || model.name;
        if (!(await tableExists(table))) continue;
        const cols = await columnsOf(table);
        for (const field of model.fields) {
          if (field.kind !== "scalar" || field.isList) continue;
          const column = field.dbName || field.name;
          if (cols.has(column)) continue;
          const type = sqlType(field.type);
          const def = defaultFor(field);
          let ddl;
          if (!field.isRequired) {
            ddl = `ALTER TABLE "${table}" ADD COLUMN "${column}" ${type}`;
          } else if (def) {
            ddl = `ALTER TABLE "${table}" ADD COLUMN "${column}" ${type} NOT NULL DEFAULT ${def.sql}`;
          } else {
            // Requerida sin default (p. ej. FK): se agrega nullable para no
            // romper filas existentes; las consultas nuevas la llenan.
            console.log(`[init-db] AVISO: ${table}.${column} requerida sin default, se agrega nullable`);
            ddl = `ALTER TABLE "${table}" ADD COLUMN "${column}" ${type}`;
          }
          console.log(`[init-db] Reparando ${table}.${column} (${type})`);
          await exec(ddl);
          repaired++;
        }
      }
      if (repaired > 0) console.log(`[init-db] Columnas reparadas: ${repaired}`);
    } catch (e) {
      console.error("[init-db] No se pudo reconciliar contra el esquema:", e && e.message ? e.message : e);
    }

    // Códigos de barras duplicados: si un producto ACTIVO usa un código, el
    // producto inactivo que lo conservaba se queda sin él. Así el escáner no
    // puede cobrar el registro viejo con su precio anterior.
    try {
      if (await tableExists('products')) {
        const pcols = await columnsOf('products');
        if (pcols.has('barcode') && pcols.has('active')) {
          const dupRows = await prisma.$queryRawUnsafe(
            `SELECT COUNT(*) as n FROM products WHERE active = 0 AND barcode <> '' AND barcode IN (SELECT barcode FROM products WHERE active = 1 AND barcode <> '')`
          );
          const dupCount = Number(dupRows && dupRows[0] ? dupRows[0].n : 0);
          if (dupCount > 0) {
            await exec(
              `UPDATE products SET barcode = '' WHERE active = 0 AND barcode <> '' AND barcode IN (SELECT barcode FROM products WHERE active = 1 AND barcode <> '')`,
              { optional: true }
            );
            console.log(`[init-db] Códigos liberados de productos inactivos duplicados: ${dupCount}`);
          }
        }
      }
    } catch (e) {
      console.error('[init-db] No se pudieron liberar códigos duplicados:', e && e.message ? e.message : e);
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
      `[init-db] ${isFresh ? 'BD nueva' : 'BD existente'} · migraciones procesadas: ${appliedNow} · errores: ${failed}` +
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
