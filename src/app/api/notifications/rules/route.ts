import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isAdminRole } from "@/lib/roles";

// GET/POST /api/notifications/rules — reglas evento → canal (§5.4), ADMIN.
const EVENTS = new Set(["order.created", "shift.closed", "report.generated", "automation.run"]);
const CHANNELS = new Set(["inapp", "email", "whatsapp"]);

export async function GET() {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
  if (!isAdminRole(session.user.role)) return Response.json({ error: "Solo un administrador" }, { status: 403 });
  const rules = await prisma.notificationRule.findMany({ orderBy: [{ event: "asc" }, { channel: "asc" }] });
  return Response.json({ rules });
}

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
  if (!isAdminRole(session.user.role)) return Response.json({ error: "Solo un administrador" }, { status: 403 });

  const body = (await request.json().catch(() => null)) as { event?: string; channel?: string; target?: string; active?: boolean } | null;
  const event = String(body?.event || "");
  const channel = String(body?.channel || "");
  if (!EVENTS.has(event)) return Response.json({ error: "Evento inválido" }, { status: 400 });
  if (!CHANNELS.has(channel)) return Response.json({ error: "Canal inválido" }, { status: 400 });

  const target = String(body?.target || "").replace(/[^\d,;\s+]/g, "").slice(0, 500);
  const active = body?.active !== false;

  // Unique compuesto (event, channel, target): se busca por evento+canal y se
  // actualiza la primera regla (target nuevo o desactivación).
  const existing = await prisma.notificationRule.findFirst({ where: { event, channel } });
  let rule;
  if (existing) {
    rule = await prisma.notificationRule.update({ where: { id: existing.id }, data: { target, active } });
  } else {
    rule = await prisma.notificationRule.create({ data: { event, channel, target, active } });
  }
  const rules = await prisma.notificationRule.findMany({ orderBy: [{ event: "asc" }, { channel: "asc" }] });
  return Response.json({ rule, rules });
}
