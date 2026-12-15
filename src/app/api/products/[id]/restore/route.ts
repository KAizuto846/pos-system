import { auth } from "@/lib/auth";
import { isAdminRole } from "@/lib/roles";
import { restoreProduct } from "@/lib/retire";
import { getClientIp } from "@/lib/audit";

// POST /api/products/[id]/restore — reactiva un producto retirado (solo ADMIN).
// Si era una caja, sus piezas NO se reactivan solas (decisión de §1.5).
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
      return Response.json({ error: "Solo un administrador puede reactivar productos" }, { status: 403 });
    }

    const { id } = await params;
    const productId = parseInt(id, 10);
    if (isNaN(productId)) {
      return Response.json({ error: "ID inválido" }, { status: 400 });
    }

    const result = await restoreProduct(productId, {
      id: parseInt(session.user.id, 10),
      name: session.user.name || "",
      role: session.user.role || "",
      ip: getClientIp(request),
    });

    if (!result.ok) {
      return Response.json({ error: result.error || "No se pudo reactivar" }, { status: 404 });
    }
    return Response.json({ success: true });
  } catch (error) {
    console.error("Error restoring product:", error);
    return Response.json({ error: "Error al reactivar producto" }, { status: 500 });
  }
}
