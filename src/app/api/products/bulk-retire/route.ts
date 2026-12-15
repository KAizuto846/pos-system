import { auth } from "@/lib/auth";
import { isAdminRole } from "@/lib/roles";
import { retireProducts, isValidRetireReason } from "@/lib/retire";
import { getClientIp } from "@/lib/audit";

// POST /api/products/bulk-retire — retiro en bloque (solo ADMIN).
// Cada producto pasa por la misma regla de referencias y auditoría; nunca borra.
export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    if (!isAdminRole(session.user.role)) {
      return Response.json({ error: "Solo un administrador puede retirar productos" }, { status: 403 });
    }

    let body: { ids?: unknown; reason?: unknown; note?: unknown } = {};
    try {
      body = await request.json();
    } catch {
      return Response.json({ error: "Cuerpo inválido" }, { status: 400 });
    }

    const ids = Array.isArray(body.ids)
      ? body.ids.filter((n): n is number => typeof n === "number" && Number.isInteger(n) && n > 0)
      : [];
    if (ids.length === 0) {
      return Response.json({ error: "Se requiere al menos un producto" }, { status: 400 });
    }
    if (ids.length > 500) {
      return Response.json({ error: "Máximo 500 productos por lote" }, { status: 400 });
    }
    if (!isValidRetireReason(body.reason)) {
      return Response.json(
        { error: "Motivo inválido. Usa: unsold, duplicate, error, discontinued u other." },
        { status: 400 }
      );
    }

    const note = typeof body.note === "string" ? body.note.slice(0, 500) : "";
    const outcomes = await retireProducts(ids, body.reason, note, {
      id: parseInt(session.user.id, 10),
      name: session.user.name || "",
      role: session.user.role || "",
      ip: getClientIp(request),
    });

    const retired = outcomes.filter((o) => o.retired && !o.error);
    const failed = outcomes.filter((o) => o.error);
    return Response.json({
      success: true,
      retired: retired.length,
      alreadyRetired: retired.filter((o) => o.alreadyRetired).length,
      failed,
      outcomes: retired,
    });
  } catch (error) {
    console.error("Error bulk retiring products:", error);
    return Response.json({ error: "Error al retirar productos" }, { status: 500 });
  }
}
