import { auth } from "@/lib/auth";
import { isAdminRole } from "@/lib/roles";
import { getRentability } from "@/lib/analytics/rentability-server";

// GET /api/analytics/rentability?from&to — indicadores de rentabilidad (ADMIN).
// Un CASHIER recibe 403: la respuesta trae costos y márgenes.
export async function GET(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    if (!isAdminRole(session.user.role)) {
      return Response.json({ error: "Solo un administrador puede ver rentabilidad" }, { status: 403 });
    }

    const url = new URL(request.url);
    const now = new Date();
    const parse = (v: string | null, fallback: Date) => {
      if (!v) return fallback;
      const d = new Date(v);
      return isNaN(d.getTime()) ? fallback : d;
    };
    const to = parse(url.searchParams.get("to"), now);
    const from = parse(url.searchParams.get("from"), new Date(to.getTime() - 30 * 86_400_000));
    if (from > to) {
      return Response.json({ error: "El rango es inválido (from > to)" }, { status: 400 });
    }

    const data = await getRentability(from, to);
    return Response.json(data);
  } catch (error) {
    console.error("Error computing rentability:", error);
    return Response.json({ error: "Error al calcular rentabilidad" }, { status: 500 });
  }
}
