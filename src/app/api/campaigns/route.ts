import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isAdminRole } from "@/lib/roles";
import { logAudit, getClientIp } from "@/lib/audit";

// GET/POST /api/campaigns — campañas en borrador (§8.2). Crear no envía nada.
const GOALS = new Set(["liquidar_stock", "atraer_inactivos", "dar_a_conocer", "aclarar_vencimiento"]);

export async function GET() {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
  if (!isAdminRole(session.user.role)) return Response.json({ error: "Solo un administrador" }, { status: 403 });
  const campaigns = await prisma.campaign.findMany({ orderBy: { id: "desc" }, take: 50, include: { _count: { select: { recipients: true } } } });
  // Conteo por estado de destinatarios para las barras de la ventana.
  const groups = await prisma.campaignRecipient.groupBy({ by: ["campaignId", "status"], _count: { _all: true } });
  const stats: Record<number, Record<string, number>> = {};
  for (const g of groups) {
    stats[g.campaignId] ??= {};
    stats[g.campaignId][g.status] = g._count._all;
  }
  return Response.json({ campaigns: campaigns.map((c) => ({ ...c, recipientStats: stats[c.id] ?? {} })) });
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
    if (!isAdminRole(session.user.role)) return Response.json({ error: "Solo un administrador" }, { status: 403 });

    const body = (await request.json().catch(() => null)) as
      | { name?: string; goal?: string; channel?: string; body?: string; segment?: unknown; dailyCap?: number; sendFrom?: string; sendTo?: string }
      | null;
    const name = String(body?.name || "").trim().slice(0, 100);
    if (!name) return Response.json({ error: "Ponle nombre a la campaña" }, { status: 400 });
    const text = String(body?.body || "").trim();
    if (!text) return Response.json({ error: "Escribe el texto del mensaje" }, { status: 400 });
    const goal = GOALS.has(String(body?.goal)) ? String(body?.goal) : "dar_a_conocer";
    const channel = ["whatsapp", "email", "ambos"].includes(String(body?.channel)) ? String(body?.channel) : "whatsapp";
    const dailyCap = Math.min(500, Math.max(1, Number(body?.dailyCap) || 50));

    const created = await prisma.campaign.create({
      data: {
        name,
        goal,
        channel,
        body: text.slice(0, 1000),
        segment: JSON.stringify(body?.segment && typeof body.segment === "object" ? body.segment : {}),
        dailyCap,
        sendFrom: body?.sendFrom || "09:00",
        sendTo: body?.sendTo || "20:00",
        status: "draft",
        createdById: parseInt(session.user.id, 10),
      },
    });

    void logAudit({
      userId: parseInt(session.user.id, 10),
      userName: session.user.name,
      userRole: session.user.role,
      action: "create",
      entity: "campaign",
      entityId: created.id,
      description: `Campaña creada en borrador: ${name}`,
      ip: getClientIp(request),
    });

    return Response.json(created, { status: 201 });
  } catch (e) {
    console.error("campaigns POST:", e);
    return Response.json({ error: "Error al crear la campaña" }, { status: 500 });
  }
}
