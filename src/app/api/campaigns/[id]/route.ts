import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isAdminRole } from "@/lib/roles";
import { audienceCounts, setCampaignStatus, type Segment } from "@/lib/campaigns";
import { logAudit, getClientIp } from "@/lib/audit";

// GET /api/campaigns/[id] — detalle + conteo del segmento.
// POST /api/campaigns/[id] {action: launch|pause|resume|cancel|retry}
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
  if (!isAdminRole(session.user.role)) return Response.json({ error: "Solo un administrador" }, { status: 403 });

  const { id } = await params;
  const cid = parseInt(id, 10);
  const campaign = await prisma.campaign.findUnique({ where: { id: cid } });
  if (!campaign) return Response.json({ error: "Campaña no encontrada" }, { status: 404 });

  const seg = JSON.parse(campaign.segment || "{}") as Segment;
  const counts = await audienceCounts(seg);
  const groups = await prisma.campaignRecipient.groupBy({ by: ["status"], where: { campaignId: cid }, _count: { _all: true } });
  const recipients = Object.fromEntries(groups.map((g) => [g.status, g._count._all]));
  return Response.json({ campaign, audience: counts, recipients });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
  if (!isAdminRole(session.user.role)) return Response.json({ error: "Solo un administrador" }, { status: 403 });

  const { id } = await params;
  const cid = parseInt(id, 10);
  if (!Number.isInteger(cid)) return Response.json({ error: "ID inválido" }, { status: 400 });
  const body = (await request.json().catch(() => null)) as { action?: string } | null;
  const action = String(body?.action || "");
  if (!["launch", "pause", "resume", "cancel", "retry"].includes(action)) {
    return Response.json({ error: "Acción inválida (launch, pause, resume, cancel, retry)" }, { status: 400 });
  }
  const res = await setCampaignStatus(cid, action as "launch" | "pause" | "resume" | "cancel" | "retry");
  if (!res.ok) return Response.json({ error: res.error }, { status: 400 });
  return Response.json(res);
}

// PUT /api/campaigns/[id] — ADMIN edita los datos de una campaña (nombre,
// texto, objetivo, canal, ventana horaria, tope diario). No cambia el estado.
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
    if (!isAdminRole(session.user.role)) return Response.json({ error: "Solo un administrador" }, { status: 403 });
    const { id } = await params;
    const cid = parseInt(id, 10);
    if (!Number.isInteger(cid)) return Response.json({ error: "ID inválido" }, { status: 400 });
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return Response.json({ error: "Cuerpo inválido" }, { status: 400 });
    const data: Record<string, unknown> = {};
    if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim().slice(0, 100);
    if (typeof body.body === "string") data.body = body.body.trim().slice(0, 1000);
    if (typeof body.goal === "string" && ["liquidar_stock", "atraer_inactivos", "dar_a_conocer", "aclarar_vencimiento"].includes(body.goal)) data.goal = body.goal;
    if (typeof body.channel === "string" && ["whatsapp", "email", "ambos"].includes(body.channel)) data.channel = body.channel;
    if (typeof body.sendFrom === "string") data.sendFrom = body.sendFrom.slice(0, 5);
    if (typeof body.sendTo === "string") data.sendTo = body.sendTo.slice(0, 5);
    if (body.dailyCap !== undefined) data.dailyCap = Math.min(500, Math.max(1, Number(body.dailyCap) || 50));
    if (Object.keys(data).length === 0) return Response.json({ error: "Nada que actualizar" }, { status: 400 });
    const updated = await prisma.campaign.update({ where: { id: cid }, data });
    void logAudit({
      userId: parseInt(session.user.id, 10), userName: session.user.name, userRole: session.user.role,
      action: "update", entity: "campaign", entityId: cid,
      description: `Campaña editada: ${updated.name}`,
      details: data,
      ip: getClientIp(request),
    });
    return Response.json({ ok: true, campaign: updated });
  } catch (e) {
    console.error("campaigns PUT:", e);
    return Response.json({ error: "Error al guardar la campaña" }, { status: 500 });
  }
}
