import { auth } from "@/lib/auth";
import { isAdminRole } from "@/lib/roles";
import { getRetireSuggestions } from "@/lib/retire-suggestions";

// GET /api/products/retire-suggestions?days=180 — sugerencias de retiro (ADMIN).
// Solo sugiere: no retira. Devuelve los tres números que explican cada una
// (días sin venta, stock parado en dinero, margen) y su clasificación.
export async function GET(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    if (!isAdminRole(session.user.role)) {
      return Response.json({ error: "Solo un administrador puede ver sugerencias de retiro" }, { status: 403 });
    }

    const url = new URL(request.url);
    const days = parseInt(url.searchParams.get("days") || "180", 10);
    const result = await getRetireSuggestions(Number.isFinite(days) ? days : 180);
    return Response.json(result);
  } catch (error) {
    console.error("Error computing retire suggestions:", error);
    return Response.json({ error: "Error al calcular sugerencias" }, { status: 500 });
  }
}
