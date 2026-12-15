import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isAdminRole } from "@/lib/roles";
import { audienceCounts, setCampaignStatus, type Segment } from "@/lib/campaigns";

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
