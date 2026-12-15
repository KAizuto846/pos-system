import { auth } from "@/lib/auth";
import { isAdminRole } from "@/lib/roles";
import { getStockSuspects } from "@/lib/stock-suspect";

// GET /api/products/stock-suspect — productos con señales de descuadre (ADMIN).
export async function GET() {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    if (!isAdminRole(session.user.role)) {
      return Response.json({ error: "Solo un administrador puede ver el stock dudoso" }, { status: 403 });
    }
    const rows = await getStockSuspects();
    return Response.json({ suspects: rows, total: rows.length, critical: rows.filter((r) => r.critical).length });
  } catch (error) {
    console.error("Error computing stock suspects:", error);
    return Response.json({ error: "Error al calcular el stock dudoso" }, { status: 500 });
  }
}
