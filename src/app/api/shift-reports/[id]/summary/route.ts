import { auth } from "@/lib/auth";
import { isAdminRole } from "@/lib/roles";
import { loadShiftSummary } from "@/lib/shift-summary-send";

// GET /api/shift-reports/[id]/summary — resumen enriquecido calculado al vuelo
// (KPIs, pagos, top productos, texto de WhatsApp y si ya se envió).
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }

    const { id } = await params;
    const reportId = parseInt(id, 10);
    if (isNaN(reportId)) {
      return Response.json({ error: "ID inválido" }, { status: 400 });
    }

    const { prisma } = await import("@/lib/db");
    const report = await prisma.shiftReport.findUnique({ where: { id: reportId }, select: { userId: true } });
    if (!report) {
      return Response.json({ error: "Corte no encontrado" }, { status: 404 });
    }
    if (parseInt(session.user.id, 10) !== report.userId && !isAdminRole(session.user.role)) {
      return Response.json({ error: "No puedes ver el corte de otro usuario" }, { status: 403 });
    }

    const loaded = await loadShiftSummary(reportId);
    if (!loaded) {
      return Response.json({ error: "Corte no encontrado" }, { status: 404 });
    }

    return Response.json({
      reportId: loaded.reportId,
      userName: loaded.userName,
      sentChannels: loaded.sentChannels,
      sentAt: loaded.sentAt,
      summary: loaded.summary,
    });
  } catch (error) {
    console.error("Error reading shift summary:", error);
    return Response.json({ error: "Error al leer el resumen" }, { status: 500 });
  }
}
