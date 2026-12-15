import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isAdminRole } from "@/lib/roles";
import { previewAutomation, runAutomation, type AutomationRow } from "@/lib/order-automation-server";

// POST /api/automations/[id]/run
//   { dryRun: true }  → devuelve la tabla propuesta sin crear nada («Probar»)
//   { }               → ejecuta ahora (un solo pedido por día: runKey)
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
    if (!isAdminRole(session.user.role)) {
      return Response.json({ error: "Solo un administrador puede ejecutar automatizaciones" }, { status: 403 });
    }
    const { id } = await params;
    const autoId = parseInt(id, 10);
    if (isNaN(autoId)) return Response.json({ error: "ID inválido" }, { status: 400 });

    const row = await prisma.orderAutomation.findUnique({ where: { id: autoId } });
    if (!row) return Response.json({ error: "Automatización no encontrada" }, { status: 404 });

    const body = (await request.json().catch(() => ({}))) as { dryRun?: boolean };
    const auto = row as unknown as AutomationRow;

    if (body?.dryRun === true) {
      const plan = await previewAutomation(auto);
      return Response.json({ dryRun: true, ...plan });
    }

    const result = await runAutomation(auto, { force: body && (body as { force?: boolean }).force === true });
    if (result.status === "failed") {
      return Response.json({ error: result.message, ...result }, { status: 500 });
    }
    return Response.json(result);
  } catch (e) {
    console.error("automations run:", e);
    return Response.json({ error: "Error al ejecutar la automatización" }, { status: 500 });
  }
}
