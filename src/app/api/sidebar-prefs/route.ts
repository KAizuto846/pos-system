import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isAdminRole } from "@/lib/roles";
import { logAudit, getClientIp } from "@/lib/audit";
import {
  HIDEABLE_WINDOWS,
  SIDEBAR_SETTING_KEY,
  sanitizeHiddenSidebar,
} from "@/lib/sidebar-prefs";

async function readHidden(): Promise<string[]> {
  try {
    const row = await prisma.appSetting.findUnique({ where: { key: SIDEBAR_SETTING_KEY } });
    if (!row) return [];
    return sanitizeHiddenSidebar(JSON.parse(row.value));
  } catch {
    return [];
  }
}

// GET /api/sidebar-prefs — ventanas ocultas de la barra + catálogo para elegir.
export async function GET() {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
  const hidden = await readHidden();
  return Response.json({ hidden, windows: HIDEABLE_WINDOWS });
}

// PUT /api/sidebar-prefs — ADMIN guarda las ventanas que se ocultan de la barra
// y aparecen dentro de "Mi cuenta".
export async function PUT(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
    if (!isAdminRole(session.user.role)) {
      return Response.json({ error: "Solo un administrador" }, { status: 403 });
    }
    const body = (await request.json().catch(() => null)) as { hidden?: unknown } | null;
    const hidden = sanitizeHiddenSidebar(body?.hidden);
    await prisma.appSetting.upsert({
      where: { key: SIDEBAR_SETTING_KEY },
      update: { value: JSON.stringify(hidden) },
      create: { key: SIDEBAR_SETTING_KEY, value: JSON.stringify(hidden) },
    });
    void logAudit({
      userId: parseInt(session.user.id, 10),
      userName: session.user.name,
      userRole: session.user.role,
      action: "update",
      entity: "sidebar_prefs",
      entityId: 0,
      description: "Ventanas ocultas de la barra lateral actualizadas",
      details: { hidden },
      ip: getClientIp(request),
    });
    return Response.json({ ok: true, hidden });
  } catch (e) {
    console.error("sidebar-prefs PUT:", e);
    return Response.json({ error: "Error al guardar la barra lateral" }, { status: 500 });
  }
}
