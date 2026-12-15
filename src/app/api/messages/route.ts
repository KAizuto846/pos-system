import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isAdminRole } from "@/lib/roles";

// GET /api/messages — bitácora de mensajes (§8.2), más recientes primero.
export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
  if (!isAdminRole(session.user.role)) return Response.json({ error: "Solo un administrador" }, { status: 403 });

  const url = new URL(request.url);
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") || 50)));
  const logs = await prisma.messageLog.findMany({ orderBy: { id: "desc" }, take: limit });
  return Response.json({ messages: logs });
}
