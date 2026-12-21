import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { logAudit, getClientIp } from "@/lib/audit";
import { isAdminRole } from "@/lib/roles";
import { logChange } from "@/lib/sync-engine";
import { getDeviceId } from "@/lib/sync-utils";

// GET/POST /api/automations — automatizaciones de pedidos (§4). Solo ADMIN.
export async function GET() {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
    if (!isAdminRole(session.user.role)) {
      return Response.json({ error: "Solo un administrador puede ver automatizaciones" }, { status: 403 });
    }

    const automations = await prisma.orderAutomation.findMany({
      orderBy: { id: "asc" },
      include: { runs: { orderBy: { triggeredAt: "desc" }, take: 5 } },
    });
    const supplierIds = [...new Set(automations.flatMap((a) => JSON.parse(a.supplierIds || "[]") as number[]))];
    const suppliers = await prisma.supplier.findMany({ where: { id: { in: supplierIds } }, select: { id: true, name: true, frequencyType: true } });

    return Response.json({
      automations: automations.map((a) => ({
        ...a,
        suppliers: (JSON.parse(a.supplierIds || "[]") as number[]).map((id) => suppliers.find((s) => s.id === id)).filter(Boolean),
      })),
    });
  } catch (e) {
    console.error("automations GET:", e);
    return Response.json({ error: "Error al cargar automatizaciones" }, { status: 500 });
  }
}

const TRIGGERS = new Set(["visit", "low_stock", "schedule"]);

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
    if (!isAdminRole(session.user.role)) {
      return Response.json({ error: "Solo un administrador puede crear automatizaciones" }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return Response.json({ error: "Cuerpo inválido" }, { status: 400 });

    const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
    if (!name) return Response.json({ error: "Ponle nombre a la automatización" }, { status: 400 });

    const supplierIds: number[] = Array.isArray(body.supplierIds)
      ? body.supplierIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)
      : [];
    if (supplierIds.length === 0) return Response.json({ error: "Elige al menos un proveedor" }, { status: 400 });

    const trigger = String(body.trigger || "low_stock");
    if (!TRIGGERS.has(trigger)) return Response.json({ error: "Disparador inválido (visit, low_stock, schedule)" }, { status: 400 });

    // Un proveedor con frequencyType = none no puede dispararse por visita (§4.7 #5).
    if (trigger === "visit") {
      const suppliers = await prisma.supplier.findMany({ where: { id: { in: supplierIds } }, select: { name: true, frequencyType: true } });
      const noFreq = suppliers.filter((s) => s.frequencyType === "none");
      if (noFreq.length > 0) {
        return Response.json(
          { error: `Estos proveedores no tienen frecuencia de visita: ${noFreq.map((s) => s.name).join(", ")}` },
          { status: 400 }
        );
      }
    }

    const config = body.config && typeof body.config === "object" ? body.config : {};
    const lead = Number(config.leadDays ?? 7);
    const safety = Number(config.safetyDays ?? 7);
    if (!Number.isFinite(lead) || lead < 0 || lead > 365 || !Number.isFinite(safety) || safety < 0 || safety > 365) {
      return Response.json({ error: "leadDays y safetyDays deben estar entre 0 y 365" }, { status: 400 });
    }
    if (config.minMarginPct != null && (!Number.isFinite(Number(config.minMarginPct)) || Number(config.minMarginPct) < 0 || Number(config.minMarginPct) > 100)) {
      return Response.json({ error: "El margen mínimo debe estar entre 0 y 100" }, { status: 400 });
    }
    const action = config.action ?? "draft";
    if (!["draft", "draft_email", "notify_only"].includes(String(action))) {
      return Response.json({ error: "Acción inválida (draft, draft_email, notify_only)" }, { status: 400 });
    }
    // Ventana de ventas (default 30 días). Nunca se pierden días: si el último
    // pedido es más viejo, se extiende automáticamente.
    const windowDaysRaw = config.windowDays;
    const windowDays = windowDaysRaw == null ? 30 : Number(windowDaysRaw);
    if (!Number.isFinite(windowDays) || windowDays < 1 || windowDays > 365) {
      return Response.json({ error: "windowDays debe estar entre 1 y 365" }, { status: 400 });
    }
    const catchUpOnBoot = config.catchUpOnBoot !== false;

    // Horario del disparador (schedule / low_stock). Se acepta en schedule o config.
    const schedIn = body.schedule && typeof body.schedule === "object" ? body.schedule : {};
    const rawTime = schedIn.time ?? config.time ?? (trigger === "schedule" ? "08:00" : "08:00");
    const time = String(rawTime);
    if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(time)) {
      return Response.json({ error: "Hora inválida (formato HH:MM)" }, { status: 400 });
    }
    const rawDow = schedIn.dayOfWeek ?? config.dayOfWeek;
    const dayOfWeek = rawDow == null || rawDow === "" ? null : Number(rawDow);
    if (dayOfWeek !== null && (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6)) {
      return Response.json({ error: "dayOfWeek debe ser 0 (domingo) a 6 (sábado)" }, { status: 400 });
    }
    const offsetDays = Number(schedIn.offsetDays ?? 0);
    const schedule = {
      ...(dayOfWeek !== null ? { dayOfWeek } : {}),
      time,
      ...(Number.isFinite(offsetDays) && offsetDays !== 0 ? { offsetDays } : {}),
    };
    const cleanConfig = { ...config, leadDays: lead, safetyDays: safety, action, windowDays, catchUpOnBoot };
    delete (cleanConfig as Record<string, unknown>).time;
    delete (cleanConfig as Record<string, unknown>).dayOfWeek;

    const created = await prisma.orderAutomation.create({
      data: {
        name,
        active: body.active !== false,
        supplierIds: JSON.stringify(supplierIds),
        trigger,
        schedule: JSON.stringify(schedule),
        config: JSON.stringify(cleanConfig),
        createdById: parseInt(session.user.id, 10),
      },
    });

    void logChange(getDeviceId(), "CREATE", "orderautomation", created.id, {
      id: created.id,
      name: created.name,
      active: created.active,
      supplierIds: created.supplierIds,
      trigger: created.trigger,
      schedule: created.schedule,
      config: created.config,
    });

    void logAudit({
      userId: parseInt(session.user.id, 10),
      userName: session.user.name,
      userRole: session.user.role,
      action: "create",
      entity: "order_automation",
      entityId: created.id,
      description: `Automatización de pedidos creada: ${name}`,
      ip: getClientIp(request),
    });

    return Response.json(created, { status: 201 });
  } catch (e) {
    console.error("automations POST:", e);
    return Response.json({ error: "Error al crear la automatización" }, { status: 500 });
  }
}
