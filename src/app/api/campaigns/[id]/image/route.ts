import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isAdminRole } from "@/lib/roles";
import { getAiConfig } from "@/lib/agent/config";
import { generateCampaignImage } from "@/lib/agent/image";

// POST /api/campaigns/[id]/image — genera la pieza con el modelo de imágenes
// configurado (§8.5) y la guarda en public/campaigns → Campaign.mediaPath.
// Sin `imageModel`, responde 409 { needsCanvas: true } para que la ventana la
// componga con canvas en el navegador.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
  if (!isAdminRole(session.user.role)) return Response.json({ error: "Solo un administrador" }, { status: 403 });

  const { id } = await params;
  const cid = parseInt(id, 10);
  if (!Number.isInteger(cid)) return Response.json({ error: "ID inválido" }, { status: 400 });

  const campaign = await prisma.campaign.findUnique({ where: { id: cid }, select: { id: true, name: true, body: true } });
  if (!campaign) return Response.json({ error: "Campaña no encontrada" }, { status: 404 });

  const cfg = await getAiConfig();
  if (!cfg.enabled || !cfg.imageModel) {
    return Response.json({ needsCanvas: true, error: "Sin modelo de imágenes: se compone la pieza con canvas" }, { status: 409 });
  }

  const result = await generateCampaignImage(cfg, campaign.name, campaign.body);
  if (!result.ok || !result.mediaPath) {
    return Response.json({ error: result.error || "No se pudo generar la imagen" }, { status: 502 });
  }
  await prisma.campaign.update({ where: { id: cid }, data: { mediaPath: result.mediaPath } });
  return Response.json({ ok: true, mediaPath: result.mediaPath });
}
