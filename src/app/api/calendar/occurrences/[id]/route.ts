import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { logAudit, getClientIp } from "@/lib/audit";

// PATCH /api/calendar/occurrences/[id] — decide sobre UNA ocurrencia sin tocar
// la regla de la serie (§3.2):
//   { action: "done" }                      → completada
//   { action: "skip" }                      → saltada
//   { action: "move", scheduledAt: ISO }    → movida (se guarda la fecha original)
//   { action: "reopen" }                    → vuelve a pendiente
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });

    const { id } = await params;
    const occurrenceId = parseInt(id, 10);
    if (isNaN(occurrenceId)) return Response.json({ error: "ID inválido" }, { status: 400 });

    const occ = await prisma.calendarOccurrence.findUnique({
      where: { id: occurrenceId },
      select: { id: true, eventId: true, status: true, scheduledAt: true, originalScheduledAt: true },
    });
    if (!occ) return Response.json({ error: "Ocurrencia no encontrada" }, { status: 404 });

    const body = (await request.json().catch(() => null)) as { action?: string; scheduledAt?: string } | null;
    const action = body?.action;
    const userId = parseInt(session.user.id, 10);
    const now = new Date();

    if (action === "done") {
      const updated = await prisma.calendarOccurrence.update({
        where: { id: occurrenceId },
        data: { status: "done", completedAt: now, completedById: userId },
      });
      await logAudit({
        userId,
        userName: session.user.name,
        userRole: session.user.role,
        action: "update",
        entity: "calendar_occurrence",
        entityId: occurrenceId,
        description: "Recordatorio marcado como hecho",
        ip: getClientIp(request),
      });
      return Response.json({ occurrence: updated });
    }

    if (action === "skip") {
      const updated = await prisma.calendarOccurrence.update({
        where: { id: occurrenceId },
        data: { status: "skipped", completedAt: now },
      });
      return Response.json({ occurrence: updated });
    }

    if (action === "reopen") {
      const updated = await prisma.calendarOccurrence.update({
        where: { id: occurrenceId },
        data: { status: "pending", completedAt: null, completedById: null },
      });
      return Response.json({ occurrence: updated });
    }

    if (action === "move") {
      const at = body?.scheduledAt ? new Date(body.scheduledAt) : null;
      if (!at || isNaN(at.getTime())) {
        return Response.json({ error: "Indica la nueva fecha y hora" }, { status: 400 });
      }
      const updated = await prisma.calendarOccurrence.update({
        where: { id: occurrenceId },
        data: { status: "moved", scheduledAt: at },
      });
      return Response.json({ occurrence: updated });
    }

    return Response.json({ error: "Acción inválida (done, skip, move, reopen)" }, { status: 400 });
  } catch (e) {
    console.error("calendar occurrence PATCH:", e);
    return Response.json({ error: "Error al actualizar la ocurrencia" }, { status: 500 });
  }
}
