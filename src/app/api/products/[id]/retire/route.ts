import { auth } from "@/lib/auth";
import { isAdminRole } from "@/lib/roles";
import { retireProducts, isValidRetireReason } from "@/lib/retire";
import { getClientIp } from "@/lib/audit";

// POST /api/products/[id]/retire — retira un producto con motivo (solo ADMIN).
// Conserva la fila y el historial; libera el código de barras (DISENO-MEJORAS-13 §1.2).
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    if (!isAdminRole(session.user.role)) {
      return Response.json({ error: "Solo un administrador puede retirar productos" }, { status: 403 });
    }

    const { id } = await params;
    const productId = parseInt(id, 10);
    if (isNaN(productId)) {
      return Response.json({ error: "ID inválido" }, { status: 400 });
    }

    let body: { reason?: unknown; note?: unknown } = {};
    try {
      body = await request.json();
    } catch {
      return Response.json({ error: "Cuerpo inválido" }, { status: 400 });
    }

    if (!isValidRetireReason(body.reason)) {
      return Response.json(
        { error: "Motivo inválido. Usa: unsold, duplicate, error, discontinued u other." },
        { status: 400 }
      );
    }

    const note = typeof body.note === "string" ? body.note.slice(0, 500) : "";
    const outcomes = await retireProducts(
      [productId],
      body.reason,
      note,
      {
        id: parseInt(session.user.id, 10),
        name: session.user.name || "",
        role: session.user.role || "",
        ip: getClientIp(request),
      }
    );

    const outcome = outcomes[0];
    if (!outcome || outcome.error) {
      return Response.json({ error: outcome?.error || "Producto no encontrado" }, { status: 404 });
    }

    return Response.json({ success: true, ...outcome });
  } catch (error) {
    console.error("Error retiring product:", error);
    return Response.json({ error: "Error al retirar producto" }, { status: 500 });
  }
}
