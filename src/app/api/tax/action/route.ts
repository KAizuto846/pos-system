import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getTaxRule, invalidateTaxRuleCache } from "@/lib/tax-rule";
import { logAudit, getClientIp } from "@/lib/audit";

// POST /api/tax/action - acciones manuales (solo admin)
// body: { action: "apply" | "revert" | "schedule" }
export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }
    if (session.user.role !== "ADMIN") {
      return NextResponse.json({ error: "Solo administradores" }, { status: 403 });
    }

    const { action } = await request.json();
    const rule = await getTaxRule();
    if (!rule) {
      return NextResponse.json({ error: "Primero configura el impuesto" }, { status: 400 });
    }
    if (!["apply", "revert", "schedule"].includes(action)) {
      return NextResponse.json({ error: "Accion invalida" }, { status: 400 });
    }

    const nextStatus =
    action === "apply" ? "forced_on" : action === "revert" ? "forced_off" : "schedule";

    // Duración: al aplicar con "aplicar durante N horas", fija la expiración.
    // Al revertir o volver a horario, limpia la expiración.
    let forcedUntil: Date | null = null;
    if (nextStatus === "forced_on" && rule.durationHours && rule.durationHours > 0) {
    forcedUntil = new Date(Date.now() + rule.durationHours * 60 * 60 * 1000);
    }

    const saved = await prisma.taxRule.update({
    where: { id: rule.id },
    data: { status: nextStatus, forcedUntil },
    });

    invalidateTaxRuleCache();

    const userName = session.user.name || session.user.email || "Admin";
    const note =
      action === "apply"
        ? "Impuesto activado manualmente"
        : action === "revert"
          ? "Impuesto revertido manualmente"
          : "Volver a horario automatico";

    await prisma.taxLog.create({
      data: { ruleId: rule.id, action, userName, note },
    });

    void logAudit({
      userId: parseInt(session.user.id, 10),
      userName: session.user.name,
      userRole: session.user.role,
      action: "update",
      entity: "tax",
      entityId: rule.id,
      description: `Impuesto: ${note} (${action})`,
      details: { action, status: nextStatus },
      ip: getClientIp(request),
    });

    return NextResponse.json({ ok: true, status: saved.status });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Error" },
      { status: 500 }
    );
  }
}