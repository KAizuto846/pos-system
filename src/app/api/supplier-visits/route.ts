import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { broadcast } from "@/lib/broadcast";
import { logAudit, getClientIp } from "@/lib/audit";

// Ajustes puntuales de la frecuencia de un proveedor.
// La recurrencia base no se toca: cada fila es una excepción de una visita.
//   GET    ?from=&to=&supplierId=  → excepciones del rango
//   POST   { supplierId, originalDate, newDate?, kind, note? }
//   DELETE ?id=                     → restaura esa visita a la frecuencia base

const KINDS = new Set(["moved", "cancelled", "extra"]);

function dayKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const key = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  return key;
}

function atNoon(key: string): Date {
  return new Date(`${key}T12:00:00.000Z`);
}

export async function GET(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const from = dayKey(searchParams.get("from"));
    const to = dayKey(searchParams.get("to"));
    const supplierId = searchParams.get("supplierId");
    const supplier = supplierId ? Number(supplierId) : null;
    if (supplierId && !Number.isFinite(supplier)) {
      return Response.json({ error: "supplierId inválido" }, { status: 400 });
    }

    const range =
      from && to
        ? {
            OR: [
              { originalDate: { gte: atNoon(from), lte: atNoon(to) } },
              { newDate: { gte: atNoon(from), lte: atNoon(to) } },
            ],
          }
        : {};

    const overrides = await prisma.supplierVisitOverride.findMany({
      where: {
        ...(supplier ? { supplierId: supplier } : {}),
        ...range,
      },
      orderBy: { originalDate: "asc" },
    });

    return Response.json({ overrides });
  } catch (error) {
    console.error("supplier-visits GET:", error);
    return Response.json({ error: "Error al cargar los ajustes" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });

    const body = (await request.json().catch(() => null)) as {
      supplierId?: number;
      originalDate?: string;
      newDate?: string | null;
      kind?: string;
      note?: string;
    } | null;
    if (!body) return Response.json({ error: "Cuerpo inválido" }, { status: 400 });

    const supplierId = Number(body.supplierId);
    if (!Number.isFinite(supplierId) || supplierId <= 0) {
      return Response.json({ error: "Proveedor inválido" }, { status: 400 });
    }
    const kind = body.kind || "moved";
    if (!KINDS.has(kind)) {
      return Response.json({ error: "Tipo de ajuste inválido" }, { status: 400 });
    }

    const original = dayKey(body.originalDate);
    if (!original) return Response.json({ error: "Fecha original inválida" }, { status: 400 });

    let target: string | null = null;
    if (kind === "cancelled") {
      target = null;
    } else {
      target = dayKey(body.newDate ?? body.originalDate);
      if (!target) return Response.json({ error: "Fecha nueva inválida" }, { status: 400 });
    }
    // Una visita extra no existe en la frecuencia base: su "original" es su
    // propia fecha. Se guarda aparte para no pisar un movimiento del mismo día.
    const originalKey = kind === "extra" ? (target as string) : original;

    const supplier = await prisma.supplier.findUnique({ where: { id: supplierId } });
    if (!supplier) return Response.json({ error: "Proveedor no encontrado" }, { status: 404 });

    const createdById = Number(session.user.id);
    const note = (body.note || "").slice(0, 300);

    // Un solo ajuste por ocurrencia: mover dos veces actualiza el mismo.
    const existing = await prisma.supplierVisitOverride.findFirst({
      where: { supplierId, originalDate: atNoon(originalKey) },
    });

    const saved = existing
      ? await prisma.supplierVisitOverride.update({
          where: { id: existing.id },
          data: {
            newDate: target ? atNoon(target) : null,
            kind,
            note,
            createdById,
          },
        })
      : await prisma.supplierVisitOverride.create({
          data: {
            supplierId,
            originalDate: atNoon(originalKey),
            newDate: target ? atNoon(target) : null,
            kind,
            note,
            createdById,
          },
        });

    broadcast("supplier:change", { id: supplierId, visitOverrideId: saved.id });
    void logAudit({
      userId: createdById,
      userName: session.user.name,
      userRole: session.user.role,
      action: existing ? "update" : "create",
      entity: "supplierVisit",
      entityId: saved.id,
      description:
        kind === "cancelled"
          ? `Visita cancelada: ${supplier.name} del ${original}`
          : `${original === target ? "Visita agregada" : "Visita movida"}: ${supplier.name} ${original} → ${target}`,
      details: { supplierId, originalDate: original, newDate: target, kind, note },
      ip: getClientIp(request),
    });

    return Response.json(saved, { status: existing ? 200 : 201 });
  } catch (error) {
    console.error("supplier-visits POST:", error);
    return Response.json({ error: "Error al guardar el ajuste" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });

    const id = Number(new URL(request.url).searchParams.get("id"));
    if (!Number.isFinite(id) || id <= 0) {
      return Response.json({ error: "id inválido" }, { status: 400 });
    }

    const override = await prisma.supplierVisitOverride.findUnique({
      where: { id },
      include: { supplier: { select: { name: true } } },
    });
    if (!override) return Response.json({ error: "Ajuste no encontrado" }, { status: 404 });

    await prisma.supplierVisitOverride.delete({ where: { id } });
    broadcast("supplier:change", { id: override.supplierId, visitOverrideId: id });
    void logAudit({
      userId: Number(session.user.id),
      userName: session.user.name,
      userRole: session.user.role,
      action: "delete",
      entity: "supplierVisit",
      entityId: id,
      description: `Visita restaurada: ${override.supplier.name} del ${override.originalDate.toISOString().slice(0, 10)}`,
      ip: getClientIp(request),
    });

    return Response.json({ ok: true });
  } catch (error) {
    console.error("supplier-visits DELETE:", error);
    return Response.json({ error: "Error al restaurar la visita" }, { status: 500 });
  }
}
