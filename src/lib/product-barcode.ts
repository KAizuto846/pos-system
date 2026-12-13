import type { Prisma, PrismaClient } from "@prisma/client";

// Un código de barras debe apuntar a UN solo producto vendible. Si queda en un
// producto inactivo, el escáner puede seguir cobrando ese artículo con precio
// viejo aunque ya exista el producto nuevo. Reglas:
// - Si otro producto ACTIVO ya lo tiene: se rechaza (409).
// - Si solo lo tienen productos inactivos: se les quita (barcode = "") para
//   liberar el código; el producto nuevo se queda con él.

export function normalizeBarcode(value?: string | null): string {
  return (value ?? "").trim();
}

export async function claimBarcode(
  tx: Prisma.TransactionClient | PrismaClient,
  barcode: string,
  keepProductId?: number
): Promise<{ ok: true } | { ok: false; conflictName: string }> {
  const code = normalizeBarcode(barcode);
  if (!code) return { ok: true };

  const holders = await tx.product.findMany({
    where: {
      barcode: code,
      ...(keepProductId ? { id: { not: keepProductId } } : {}),
    },
    select: { id: true, name: true, active: true },
  });

  const activeHolder = holders.find((h) => h.active);
  if (activeHolder) {
    return { ok: false, conflictName: activeHolder.name };
  }

  if (holders.length > 0) {
    await tx.product.updateMany({
      where: { id: { in: holders.map((h) => h.id) } },
      data: { barcode: "" },
    });
  }

  return { ok: true };
}
