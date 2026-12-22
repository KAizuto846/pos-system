import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isAdminRole } from "@/lib/roles";
import { getAiConfig } from "@/lib/agent/config";
import { generateCampaignImage, campaignUploadsDir, campaignFileFromMediaPath } from "@/lib/agent/image";
import fs from "node:fs";
import path from "node:path";

export const runtime = "nodejs";

// GET /api/campaigns/[id]/image — sirve la imagen de la campaña desde
// POS_USER_DATA/campaigns (nunca desde public/, que es de solo lectura en Windows).
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
  const { id } = await params;
  const cid = parseInt(id, 10);
  if (!Number.isInteger(cid)) return Response.json({ error: "ID inválido" }, { status: 400 });
  const campaign = await prisma.campaign.findUnique({ where: { id: cid }, select: { mediaPath: true } });
  if (!campaign?.mediaPath) return Response.json({ error: "Sin imagen" }, { status: 404 });
  const file = campaignFileFromMediaPath(campaign.mediaPath);
  if (!file) return Response.json({ error: "Sin imagen" }, { status: 404 });
  const full = path.join(campaignUploadsDir(), file);
  if (!fs.existsSync(full)) return Response.json({ error: "Sin imagen" }, { status: 404 });
  const buffer = fs.readFileSync(full);
  const isJpg = buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8;
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": isJpg ? "image/jpeg" : "image/png",
      "Content-Length": String(buffer.length),
      "Cache-Control": "private, max-age=300",
    },
  });
}

// POST /api/campaigns/[id]/image — genera la pieza con el modelo de imágenes
// configurado (§8.5) y la guarda en POS_USER_DATA/campaigns → Campaign.mediaPath.
// Acepta { prompt } opcional (la propuesta confirmada por el administrador).
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
  if (!isAdminRole(session.user.role)) return Response.json({ error: "Solo un administrador" }, { status: 403 });

  const { id } = await params;
  const cid = parseInt(id, 10);
  if (!Number.isInteger(cid)) return Response.json({ error: "ID inválido" }, { status: 400 });

  const campaign = await prisma.campaign.findUnique({ where: { id: cid }, select: { id: true, name: true, body: true } });
  if (!campaign) return Response.json({ error: "Campaña no encontrada" }, { status: 404 });

  const body = (await request.json().catch(() => null)) as { prompt?: string } | null;
  const customPrompt = typeof body?.prompt === "string" ? body.prompt : undefined;

  const cfg = await getAiConfig();
  if (!cfg.enabled || !cfg.imageModel) {
    return Response.json({ needsCanvas: true, error: "Sin modelo de imágenes: se compone la pieza con canvas" }, { status: 409 });
  }

  const result = await generateCampaignImage(cfg, campaign.name, campaign.body, customPrompt);
  if (!result.ok || !result.mediaPath) {
    return Response.json({ error: result.error || "No se pudo generar la imagen" }, { status: 502 });
  }
  await prisma.campaign.update({ where: { id: cid }, data: { mediaPath: result.mediaPath } });
  return Response.json({ ok: true, mediaPath: result.mediaPath, imageUrl: `/api/campaigns/${cid}/image` });
}
