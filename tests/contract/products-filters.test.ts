import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createTestDb, seedBasicCatalog, type TestDb } from "../helpers/test-db";

// FEAT-02: los filtros de inventario se combinan todos con AND (búsqueda,
// departamento, proveedor, rangos, estado, agotados, sin imagen...). Antes
// el filtro de proveedor machacaba el OR de la búsqueda y devolvía de más.

const h = vi.hoisted(() => ({
  client: null as unknown,
  session: { user: { id: "1", role: "ADMIN", name: "Admin Prueba" } } as {
    user: { id: string; role: string; name: string };
  } | null,
}));

vi.mock("@/lib/prisma", () => ({
  get prisma() {
    return h.client;
  },
  initializePrisma: async () => {},
}));
vi.mock("@/lib/db", () => ({
  get prisma() {
    return h.client;
  },
  initializePrisma: async () => {},
}));
vi.mock("@/lib/auth", () => ({
  auth: async () => h.session,
}));
vi.mock("@/lib/audit", () => ({
  logAudit: async () => {},
  getClientIp: () => "127.0.0.1",
}));

import { GET as productsGET } from "@/app/api/products/route";

describe("FEAT-02: filtros de productos combinables (AND)", () => {
  let db: TestDb;
  let seed: Awaited<ReturnType<typeof seedBasicCatalog>>;

  beforeAll(async () => {
    db = createTestDb("helios-product-filters");
    h.client = db.prisma;
    seed = await seedBasicCatalog(db.prisma);
    h.session = { user: { id: String(seed.admin.id), role: "ADMIN", name: seed.admin.name } };
  });

  afterAll(async () => {
    await db.cleanup();
  });

  async function list(query: string) {
    const res = await productsGET(new Request(`http://localhost/api/products?${query}`));
    expect(res.status).toBe(200);
    const data = await res.json();
    return (data.products as Array<{ name: string }>).map((p) => p.name).sort();
  }

  it("búsqueda + proveedor se combinan (no se sustituyen)", async () => {
    // "Producto Prueba" pertenece al proveedor; "Producto Prueba 2" no.
    expect(await list(`q=${encodeURIComponent("Prueba")}&supplierId=${seed.supplier.id}`)).toEqual([
      "Producto Prueba",
    ]);
    // Sin proveedor, la búsqueda trae ambos.
    expect(await list(`q=${encodeURIComponent("Prueba")}`)).toEqual([
      "Producto Prueba",
      "Producto Prueba 2",
    ]);
  });

  it("búsqueda + departamento + rango de precio + estado se combinan", async () => {
    expect(
      await list(
        `q=${encodeURIComponent("Prueba")}&departmentId=${seed.department.id}&priceMin=20&priceMax=30`
      )
    ).toEqual(["Producto Prueba 2"]);
    expect(
      await list(`q=${encodeURIComponent("Prueba")}&departmentId=${seed.department.id}&priceMax=20`)
    ).toEqual(["Producto Prueba"]);
    // Estado inactivo: ninguno de los dos productos de prueba está inactivo
    expect(await list(`q=${encodeURIComponent("Prueba")}&active=false`)).toEqual([]);
  });

  it("agotados (out=true) se combina con proveedor y búsqueda", async () => {
    const agotado = await db.prisma.product.create({
      data: {
        name: "Producto Agotado",
        barcode: "7500000000999",
        price: 5,
        cost: 2,
        stock: 0,
        minStock: 1,
        supplierId: seed.supplier.id,
      },
    });
    expect(await list(`out=true&supplierId=${seed.supplier.id}`)).toEqual(["Producto Agotado"]);
    expect(await list(`out=true&q=${encodeURIComponent("Producto Prueba")}`)).toEqual([]);
    expect(await list(`out=true&q=${encodeURIComponent("Agotado")}`)).toEqual(["Producto Agotado"]);
    expect(await list(`out=true&supplierId=999999`)).toEqual([]);
    await db.prisma.product.delete({ where: { id: agotado.id } });
  });
});
