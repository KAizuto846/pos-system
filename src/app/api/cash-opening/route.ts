import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { logAudit, getClientIp } from "@/lib/audit";

// Clave en AppSetting para las horas que el admin configura entre aperturas.
const HOURS_KEY = "cashOpenRequiredHours";
const DEFAULT_HOURS = 12;
const MAX_AMOUNT = 10_000_000;

// Lee las horas configuradas; cualquier valor inválido cae al default.
async function getRequiredHours(): Promise<number> {
  const row = await prisma.appSetting.findUnique({ where: { key: HOURS_KEY } });
  const parsed = row ? Number(row.value) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_HOURS;
}

function parseUserId(session: { user?: { id?: string } } | null): number | null {
  const id = parseInt(session?.user?.id ?? "", 10);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// GET /api/cash-opening
// Indica si al usuario le toca registrar la apertura de caja.
// required = nunca ha abierto caja o ya pasaron las horas configuradas.
export async function GET() {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    const userId = parseUserId(session);
    if (!userId) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }

    const [user, hours, escapeRows] = await Promise.all([
    prisma.user.findUnique({
    where: { id: userId },
    select: { lastCashOpening: true },
    }),
    getRequiredHours(),
    prisma.appSetting.findMany({
    where: { key: { in: ["cashEscapeEnabled", "cashEscapeKeyword"] } },
    select: { key: true, value: true },
    }),
    ]);
    const enabledRow = escapeRows.find((r) => r.key === "cashEscapeEnabled");
    const wordRow = escapeRows.find((r) => r.key === "cashEscapeKeyword");

    if (!user) {
    return Response.json({ error: "Usuario no encontrado" }, { status: 401 });
    }

    const elapsedMs = user.lastCashOpening
    ? Date.now() - user.lastCashOpening.getTime()
    : Number.POSITIVE_INFINITY;
    const required = !user.lastCashOpening || elapsedMs >= hours * 3600 * 1000;
    const escapeEnabled = enabledRow?.value === "true";

    return Response.json({
    required,
    hours,
    lastCashOpening: user.lastCashOpening ? user.lastCashOpening.toISOString() : null,
    // Escape en la MISMA respuesta: sin segunda consulta ni carrera, el botón
    // "Tengo una palabra clave" está disponible desde el primer render.
    escape: {
    enabled: escapeEnabled,
    keyword: escapeEnabled ? wordRow?.value ?? "" : "",
    },
    });
  } catch (e) {
    console.error("Error GET /api/cash-opening:", e);
    return Response.json({ error: "Error al consultar la apertura de caja" }, { status: 500 });
  }
}

// POST /api/cash-opening
// Registra el dinero inicial: crea una entrada de caja (INCOME / cash_opening)
// y marca la hora de apertura del usuario en una sola transacción.
export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    const userId = parseUserId(session);
    if (!userId) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return Response.json({ error: "Cuerpo inválido" }, { status: 400 });
    }

    const raw = (body as { amount?: unknown }).amount;
    const amount = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
    if (!Number.isFinite(amount) || amount < 0) {
      return Response.json({ error: "El monto debe ser un número mayor o igual a 0" }, { status: 400 });
    }
    if (amount > MAX_AMOUNT) {
      return Response.json({ error: "El monto es demasiado grande" }, { status: 400 });
    }
    const amountRounded = Math.round(amount * 100) / 100;

    const [user, hours] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: { lastCashOpening: true, name: true, username: true },
      }),
      getRequiredHours(),
    ]);
    if (!user) {
      return Response.json({ error: "Usuario no encontrado" }, { status: 401 });
    }

    // Evita duplicar el "Inicio de caja" (y el dinero inicial en finanzas) si
    // la caja ya está abierta. El modal solo aparece cuando required=true, esto
    // cubre peticiones repetidas o pestañas con estado viejo.
    const stillOpen =
      user.lastCashOpening &&
      Date.now() - user.lastCashOpening.getTime() < hours * 3600 * 1000;
    if (stillOpen) {
      return Response.json(
        { error: "La caja ya está abierta. Vuelve a intentarlo cuando corresponda." },
        { status: 409 }
      );
    }

    const entry = await prisma.$transaction(async (tx) => {
      const created = await tx.cashEntry.create({
        data: {
          type: "INCOME",
          category: "cash_opening",
          amount: amountRounded,
          description: "Inicio de caja",
          userId,
          recordedAt: new Date(),
        },
      });
      await tx.user.update({
        where: { id: userId },
        data: { lastCashOpening: new Date() },
      });
      return created;
    });

    void logAudit({
      userId,
      userName: session.user.name || user.name || user.username,
      userRole: session.user.role,
      action: "cash_opening",
      entity: "cash",
      entityId: userId,
      description: `Inicio de caja con ${amountRounded.toFixed(2)}`,
      details: { amount: amountRounded, cashEntryId: entry.id, hours },
      ip: getClientIp(request),
    });

    return Response.json({ ok: true });
  } catch (e) {
    console.error("Error POST /api/cash-opening:", e);
    return Response.json({ error: "Error al registrar la apertura de caja" }, { status: 500 });
  }
}

// PUT /api/cash-opening
// Solo ADMIN: configura cada cuántas horas se exige abrir caja (1–720).
export async function PUT(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    if (session.user.role !== "ADMIN") {
      return Response.json({ error: "Solo administradores" }, { status: 403 });
    }
    const userId = parseUserId(session);
    if (!userId) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return Response.json({ error: "Cuerpo inválido" }, { status: 400 });
    }
    const raw = (body as { hours?: unknown }).hours;
    const hours = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
    if (!Number.isFinite(hours) || hours < 1 || hours > 720) {
      return Response.json({ error: "Las horas deben estar entre 1 y 720" }, { status: 400 });
    }

    await prisma.appSetting.upsert({
      where: { key: HOURS_KEY },
      create: { key: HOURS_KEY, value: String(hours) },
      update: { value: String(hours) },
    });

    void logAudit({
      userId,
      userName: session.user.name,
      userRole: session.user.role,
      action: "update",
      entity: "settings",
      entityId: null,
      description: `Horas de apertura de caja: ${hours}`,
      details: { cashOpenRequiredHours: hours },
      ip: getClientIp(request),
    });

    return Response.json({ ok: true, hours });
  } catch (e) {
    console.error("Error PUT /api/cash-opening:", e);
    return Response.json({ error: "Error al guardar la configuración" }, { status: 500 });
  }
}
