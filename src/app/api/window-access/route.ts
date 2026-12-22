import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isAdminRole } from "@/lib/roles";
import { logAudit, getClientIp } from "@/lib/audit";
import { WINDOWS, DEFAULT_CASHIER_WINDOWS, sanitizeCashierWindows } from "@/lib/window-access";

const KEY = "cashierWindows";

async function getStored(): Promise<string[]> {
  try {
    const row = await prisma.appSetting.findUnique({ where: { key: KEY } });
    if (!row) return [...DEFAULT_CASHIER_WINDOWS];
    const parsed = JSON.parse(row.value) as unknown;
    return sanitizeCashierWindows(parsed);
  } catch {
    return [...DEFAULT_CASHIER_WINDOWS];
  }
}

// GET /api/window-access — ventanas permitidas al cajero + catálogo de ventanas.
export async function GET() {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
  const allowed = await getStored();
  return Response.json({ allowed, windows: WINDOWS });
}

// PUT /api/window-access — ADMIN guarda la lista de ventanas del cajero.
export async function PUT(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
    if (!isAdminRole(session.user.role)) return Response.json({ error: "Solo un administrador" }, { status: 403 });

    const body = (await request.json().catch(() => null)) as { allowed?: unknown } | null;
    const allowed = sanitizeCashierWindows(body?.allowed);
    await prisma.appSetting.upsert({
      where: { key: KEY },
      update: { value: JSON.stringify(allowed) },
      create: { key: KEY, value: JSON.stringify(allowed) },
    });
    void logAudit({
      userId: parseInt(session.user.id, 10),
      userName: session.user.name,
      userRole: session.user.role,
      action: "update",
      entity: "role_windows",
      entityId: 0,
      description: "Ventanas visibles para el cajero actualizadas",
      details: { allowed },
      ip: getClientIp(request),
    });
    return Response.json({ ok: true, allowed });
  } catch (e) {
    console.error("window-access PUT:", e);
    return Response.json({ error: "Error al guardar las ventanas" }, { status: 500 });
  }
}
