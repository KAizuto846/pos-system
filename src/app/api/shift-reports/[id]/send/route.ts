import { auth } from "@/lib/auth";
import { isAdminRole } from "@/lib/roles";
import { logAudit, getClientIp } from "@/lib/audit";
import { sendShiftSummaryEmail } from "@/lib/shift-summary-send";

// POST /api/shift-reports/[id]/send — envía el resumen del corte por correo.
// Body: { channels?: ["email"], force?: boolean }
// Si ya consta enviado y no viene force → 409 (evita duplicados).
export async function POST(
  request: Request,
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

    const report = await import("@/lib/db").then(({ prisma }) =>
      prisma.shiftReport.findUnique({ where: { id: reportId }, select: { id: true, userId: true } })
    );
    if (!report) {
      return Response.json({ error: "Corte no encontrado" }, { status: 404 });
    }
    const isOwner = parseInt(session.user.id, 10) === report.userId;
    if (!isOwner && !isAdminRole(session.user.role)) {
      return Response.json({ error: "No puedes enviar el corte de otro usuario" }, { status: 403 });
    }

    let body: { channels?: unknown; force?: unknown } = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }
    const channels = Array.isArray(body.channels) ? body.channels.map((c) => String(c)) : ["email"];
    const unsupported = channels.filter((c) => c !== "email");
    if (channels.length === 0) {
      return Response.json({ error: "Indica al menos un canal" }, { status: 400 });
    }
    if (unsupported.length > 0) {
      return Response.json(
        { error: `Canal no disponible todavía: ${unsupported.join(", ")}. Por ahora solo correo.` },
        { status: 400 }
      );
    }

    const result = await sendShiftSummaryEmail(reportId, { force: body.force === true });
    if (!result.ok) {
      if (result.alreadySent) {
        return Response.json(
          { error: result.error, alreadySent: true, channels: result.channels },
          { status: 409 }
        );
      }
      return Response.json({ error: result.error, channels: result.channels }, { status: 400 });
    }

    await logAudit({
      userId: parseInt(session.user.id, 10),
      userName: session.user.name,
      userRole: session.user.role,
      action: "update",
      entity: "shift_report",
      entityId: reportId,
      description: "Resumen de corte enviado por correo",
      details: { channels: result.channels, sent: result.sent },
      ip: getClientIp(request),
    });

    return Response.json({ success: true, sent: result.sent, channels: result.channels });
  } catch (error) {
    console.error("Error sending shift summary:", error);
    return Response.json({ error: "Error al enviar el resumen" }, { status: 500 });
  }
}
