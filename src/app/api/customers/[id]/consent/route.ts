import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isAdminRole } from "@/lib/roles";
import { logAudit, getClientIp } from "@/lib/audit";

// POST /api/customers/[id]/consent — marca/retira el consentimiento de
// marketing (§7.2). Sólo ADMIN; queda en auditoría con la fuente.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
  if (!isAdminRole(session.user.role)) return Response.json({ error: "Solo un administrador" }, { status: 403 });

  const { id } = await params;
  const cid = parseInt(id, 10);
  if (!Number.isInteger(cid)) return Response.json({ error: "ID inválido" }, { status: 400 });
  const body = (await request.json().catch(() => null)) as { optIn?: boolean; source?: string } | null;
  if (typeof body?.optIn !== "boolean") return Response.json({ error: "Indica optIn true o false" }, { status: 400 });
  const source = ["venta", "whatsapp", "manual"].includes(String(body?.source)) ? String(body?.source) : "manual";

  const customer = await prisma.customer.findUnique({ where: { id: cid }, select: { id: true, name: true } });
  if (!customer) return Response.json({ error: "Cliente no encontrado" }, { status: 404 });

  const now = new Date();
  const updated = await prisma.customer.update({
    where: { id: cid },
    data: body.optIn
      ? { marketingOptIn: true, marketingOptInAt: now, marketingOptInSource: source, marketingOptOutAt: null }
      : { marketingOptIn: false, marketingOptOutAt: now },
    select: { id: true, marketingOptIn: true, marketingOptInAt: true, marketingOptInSource: true, marketingOptOutAt: true },
  });

  void logAudit({
    userId: parseInt(session.user.id, 10),
    userName: session.user.name,
    userRole: session.user.role,
    action: "update",
    entity: "customer",
    entityId: cid,
    description: `Consentimiento de marketing ${body.optIn ? "registrado" : "retirado"} para ${customer.name}`,
    details: { optIn: body.optIn, source },
    ip: getClientIp(request),
  });

  return Response.json({ customer: updated });
}
