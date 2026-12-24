import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { logAudit, getClientIp } from "@/lib/audit";

// POST /api/cash-opening/escape — desbloquea el modal de inicio de caja con la
// palabra clave configurada en Administración.
//
// La palabra clave se valida SIEMPRE en el servidor (nunca viaja al cliente).
// Al acertar se marca lastCashOpening para que el modal no vuelva a salir y
// queda registrado en la auditoría. El dinero inicial NO se registra: la caja
// sigue sin apertura contable, tal como indica la interfaz.
const KEY_ENABLED = "cashEscapeEnabled";
const KEY_WORD = "cashEscapeKeyword";

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    const userId = parseInt(session.user.id, 10);
    if (!Number.isInteger(userId) || userId <= 0) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }

    const body = (await request.json().catch(() => null)) as { keyword?: unknown } | null;
    const keyword = typeof body?.keyword === "string" ? body.keyword.trim() : "";
    if (!keyword) {
      return Response.json({ error: "Escribe la palabra clave" }, { status: 400 });
    }
    if (keyword.length > 80) {
      return Response.json({ error: "Palabra incorrecta" }, { status: 401 });
    }

    const [enabledRow, wordRow] = await Promise.all([
      prisma.appSetting.findUnique({ where: { key: KEY_ENABLED } }),
      prisma.appSetting.findUnique({ where: { key: KEY_WORD } }),
    ]);

    if (enabledRow?.value !== "true" || !wordRow?.value) {
      return Response.json(
        {
          error:
            "La palabra clave de escape no está activada. Un administrador puede activarla en Administración → Palabra clave de escape.",
        },
        { status: 400 }
      );
    }

    if (keyword.toLowerCase() !== wordRow.value.trim().toLowerCase()) {
      return Response.json({ error: "Palabra incorrecta." }, { status: 401 });
    }

    const now = new Date();
    await prisma.user.update({
      where: { id: userId },
      data: { lastCashOpening: now },
    });

    void logAudit({
      userId,
      userName: session.user.name,
      userRole: session.user.role,
      action: "cash_escape",
      entity: "cash",
      entityId: userId,
      description: "Inicio de caja omitido con la palabra clave de escape",
      details: { usedEscapeKeyword: true },
      ip: getClientIp(request),
    });

    return Response.json({ ok: true });
  } catch (e) {
    console.error("Error POST /api/cash-opening/escape:", e);
    return Response.json({ error: "Error al validar la palabra clave" }, { status: 500 });
  }
}
