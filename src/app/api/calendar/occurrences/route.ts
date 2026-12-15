import { auth } from "@/lib/auth";
import { listOccurrences } from "@/lib/calendar-occurrences";

// GET /api/calendar/occurrences?from&to — ocurrencias recurrentes del rango.
// Materializa bajo demanda las que falten (la regla vive en el evento padre).
export async function GET(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const fromRaw = searchParams.get("from");
    const toRaw = searchParams.get("to");
    const from = fromRaw ? new Date(fromRaw) : null;
    const to = toRaw ? new Date(toRaw) : null;
    if (!from || !to || isNaN(from.getTime()) || isNaN(to.getTime())) {
      return Response.json({ error: "Indica el rango from y to" }, { status: 400 });
    }
    if (to.getTime() - from.getTime() > 400 * 86_400_000) {
      return Response.json({ error: "El rango máximo es de 400 días" }, { status: 400 });
    }

    const occurrences = await listOccurrences(from, to);
    return Response.json({ occurrences });
  } catch (e) {
    console.error("calendar occurrences GET:", e);
    return Response.json({ error: "Error al cargar las ocurrencias" }, { status: 500 });
  }
}
