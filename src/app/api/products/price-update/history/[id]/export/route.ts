import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isAdminRole } from "@/lib/roles";
import { marginPercent } from "@/lib/price-update";

// GET /api/products/price-update/history/[id]/export — CSV con la lista de
// cambios de un lote para mostrarla al personal: costo (precio de compra),
// precio anterior, precio nuevo, diferencia y márgenes.
//
// Columnas: codigo_barras, producto, precio_compra, precio_anterior,
// precio_nuevo, diferencia, variacion_pct, margen_anterior_pct, margen_nuevo_pct
export const dynamic = "force-dynamic";

interface BatchItem {
  id: number;
  name: string;
  barcode?: string;
  cost?: number;
  oldPrice: number;
  newPrice: number;
}

function parseItems(raw: string): BatchItem[] {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: BatchItem[] = [];
    for (const it of parsed) {
      if (!it || typeof it !== "object") continue;
      const o = it as Record<string, unknown>;
      const id = Number(o.id);
      const oldPrice = Number(o.oldPrice);
      const newPrice = Number(o.newPrice);
      if (!Number.isInteger(id) || id <= 0 || !Number.isFinite(oldPrice) || !Number.isFinite(newPrice)) continue;
      out.push({
        id,
        name: typeof o.name === "string" ? o.name : `#${id}`,
        barcode: typeof o.barcode === "string" ? o.barcode : undefined,
        cost: typeof o.cost === "number" && Number.isFinite(o.cost) ? o.cost : undefined,
        oldPrice,
        newPrice,
      });
    }
    return out;
  } catch {
    return [];
  }
}

function escapeCsv(value: string | number | null | undefined): string {
  const str = String(value ?? "");
  if (/[",\n\r]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

const money = (v: number) => (Math.round(v * 100) / 100).toFixed(2);
const pct = (v: number | null) => (v === null ? "" : (Math.round(v * 10) / 10).toFixed(1));

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    if (!isAdminRole(session.user.role)) {
      return Response.json({ error: "Solo un administrador puede exportar los cambios de precios" }, { status: 403 });
    }

    const { id } = await params;
    const batchId = Number(id);
    if (!Number.isInteger(batchId) || batchId <= 0) {
      return Response.json({ error: "Lote inválido" }, { status: 400 });
    }

    const batch = await prisma.priceUpdateBatch.findUnique({ where: { id: batchId } });
    if (!batch) return Response.json({ error: "Lote no encontrado" }, { status: 404 });

    const items = parseItems(batch.items);
    if (items.length === 0) {
      return Response.json({ error: "El lote no tiene productos para exportar" }, { status: 400 });
    }

    // Lotes anteriores a v0.9.72 no guardaban barcode/costo en items: se
    // completan con el producto actual (el costo de compra actual).
    const needLookup = items.filter((it) => it.cost === undefined || it.barcode === undefined).map((it) => it.id);
    const lookup = new Map<number, { barcode: string; cost: number }>();
    if (needLookup.length > 0) {
      const products = await prisma.product.findMany({
        where: { id: { in: needLookup } },
        select: { id: true, barcode: true, cost: true },
      });
      for (const p of products) lookup.set(p.id, { barcode: p.barcode, cost: p.cost });
    }

    const sorted = [...items].sort((a, b) => a.name.localeCompare(b.name, "es"));

    const header = [
      "codigo_barras",
      "producto",
      "precio_compra",
      "precio_anterior",
      "precio_nuevo",
      "diferencia",
      "variacion_pct",
      "margen_anterior_pct",
      "margen_nuevo_pct",
    ];

    const lines = sorted.map((it) => {
      const fromDb = lookup.get(it.id);
      const barcode = it.barcode ?? fromDb?.barcode ?? "";
      const cost = it.cost ?? fromDb?.cost ?? 0;
      const delta = it.newPrice - it.oldPrice;
      const varPct = it.oldPrice > 0 ? (delta / it.oldPrice) * 100 : null;
      return [
        escapeCsv(barcode),
        escapeCsv(it.name),
        money(cost),
        money(it.oldPrice),
        money(it.newPrice),
        money(delta),
        pct(varPct),
        pct(marginPercent(it.oldPrice, cost)),
        pct(marginPercent(it.newPrice, cost)),
      ].join(",");
    });

    const csv = "\uFEFF" + [header.join(","), ...lines].join("\n");
    const date = batch.createdAt.toISOString().slice(0, 10);

    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="cambio-precios-lote-${batchId}-${date}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Error exporting price update batch:", error);
    return Response.json({ error: "No se pudo exportar la lista de cambios" }, { status: 500 });
  }
}
