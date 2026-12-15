import { auth } from "@/lib/auth";
import { dueReminders } from "@/lib/calendar-occurrences";

// GET /api/reminders/due — recordatorios vencidos que deben seguir visibles
// hasta que se marquen como hechos (§3.3).
export async function GET() {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
    const userId = parseInt(session.user.id, 10);
    const reminders = await dueReminders(userId);
    return Response.json({ reminders, now: new Date().toISOString() });
  } catch (e) {
    console.error("reminders due GET:", e);
    return Response.json({ error: "Error al cargar recordatorios" }, { status: 500 });
  }
}
