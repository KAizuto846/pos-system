import { describe, it, expect, afterAll } from "vitest";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { createTestDb, REPO_ROOT } from "../helpers/test-db";

// DB-01: la migración de identidad/outbox debe ser aditiva, idempotente y
// conservar los datos de una base 0.9.74 existente. Se simula una base legacy
// quitando los objetos nuevos y volviendo a aplicar la migración con el CLI
// real de Prisma (`migrate deploy`), sobre una copia aislada.

function prismaMigrateDeploy(dbUrl: string) {
  const bin = path.join(REPO_ROOT, "node_modules", ".bin", process.platform === "win32" ? "prisma.cmd" : "prisma");
  execFileSync(bin, ["migrate", "deploy"], {
    cwd: REPO_ROOT,
    env: { ...process.env, DATABASE_URL: dbUrl, PRISMA_HIDE_UPDATE_MESSAGE: "1" },
    stdio: "pipe",
  });
}

describe("DB-01: migración 20261226000000_sync_event_identity", () => {
  const db = createTestDb("helios-mig");
  afterAll(async () => {
    await db.cleanup();
  });

  it("actualiza una base 0.9.74 sin perder sincronizaciones ni ventas", async () => {
    // 1) Construir el estado "legacy": quitar columnas/índices/tablas nuevas
    //    y la fila de la migración en _prisma_migrations.
    const statements = [
      `DROP INDEX IF EXISTS "sync_log_event_id_key"`,
      `DROP INDEX IF EXISTS "sync_log_device_id_sync_version_idx"`,
      `ALTER TABLE "sync_log" DROP COLUMN "event_id"`,
      `DROP TABLE IF EXISTS "sync_applied_events"`,
      `DROP TABLE IF EXISTS "sync_entity_map"`,
      `DROP INDEX IF EXISTS "sales_idempotency_key_key"`,
      `ALTER TABLE "sales" DROP COLUMN "idempotency_key"`,
      `DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261226000000_sync_event_identity'`,
    ];
    for (const sql of statements) await db.prisma.$executeRawUnsafe(sql);

    // 2) Datos históricos: usuario, 3 eventos de sync y una venta.
    await db.prisma.$executeRawUnsafe(
      `INSERT INTO "users" ("username", "password", "name", "role", "created_at", "updated_at") VALUES ('legacy', 'x', 'Legacy', 'ADMIN', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
    );
    for (let i = 1; i <= 3; i++) {
      await db.prisma.$executeRawUnsafe(
        `INSERT INTO "sync_log" ("device_id", "operation", "entity", "entity_id", "data", "timestamp", "synced", "sync_version")
         VALUES ('device-old', 'UPDATE', 'product', ${i}, '{"price":1}', CURRENT_TIMESTAMP, 0, ${1000 + i})`
      );
    }
    await db.prisma.$executeRawUnsafe(
      `INSERT INTO "sales" ("total", "user_id", "created_at") VALUES (12.5, 1, CURRENT_TIMESTAMP)`
    );

    // 3) Aplicar la migración con Prisma CLI sobre la base legacy.
    prismaMigrateDeploy(db.url);

    // 4) Verificaciones: datos conservados, event_id único y no nulo, tablas y
    //    columna nuevas presentes.
    const logs = await db.prisma.syncLog.findMany({ orderBy: { id: "asc" } });
    expect(logs).toHaveLength(3);
    expect(logs.every((l) => typeof l.eventId === "string" && l.eventId.length > 0)).toBe(true);
    expect(new Set(logs.map((l) => l.eventId)).size).toBe(3);

    const sales = await db.prisma.sale.findMany();
    expect(sales).toHaveLength(1);
    expect(sales[0].total).toBe(12.5);
    expect(sales[0].idempotencyKey).toBeNull();

    const tables = await db.prisma.$queryRawUnsafe<{ name: string }[]>(
      `SELECT name FROM sqlite_master WHERE type='table' AND name IN ('sync_applied_events','sync_entity_map')`
    );
    expect(tables).toHaveLength(2);

    // 5) Reejecutar `migrate deploy` es un no-op (idempotente).
    prismaMigrateDeploy(db.url);
    expect(await db.prisma.syncLog.count()).toBe(3);
  });
});
