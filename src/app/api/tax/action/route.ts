import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getTaxRules, invalidateTaxRuleCache } from "@/lib/tax-rule";
import { logAudit, getClientIp } from "@/lib/audit";

// POST /api/tax/action - acciones manuales por regla (solo admin)
// body: { action: "apply" | "revert" | "schedule", ruleId?: number }
// Sin ruleId usa la primera regla (compatibilidad).
export async function POST(request: Request) {
 try {
 const session = await auth();
 if (!session?.user) {
 return NextResponse.json({ error: "No autorizado" }, { status: 401 });
 }
 if (session.user.role !== "ADMIN") {
 return NextResponse.json({ error: "Solo administradores" }, { status: 403 });
 }

 const body = await request.json().catch(() => ({}));
 const action = String(body.action || "");
 if (!["apply", "revert", "schedule"].includes(action)) {
 return NextResponse.json({ error: "Accion invalida" }, { status: 400 });
 }
 const rules = await getTaxRules();
 if (!rules.length) {
 return NextResponse.json({ error: "Primero configura el impuesto" }, { status: 400 });
 }
 const requestedId = Number(body.ruleId);
 const rule = Number.isFinite(requestedId) && requestedId > 0
 ? rules.find((r) => r.id === requestedId)
 : rules[0];
 if (!rule) {
 return NextResponse.json({ error: "La regla ya no existe" }, { status: 404 });
 }

 const nextStatus =
 action === "apply" ? "forced_on" : action === "revert" ? "forced_off" : "schedule";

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
 const label = rule.name || `Impuesto ${rule.id}`;
 const note =
 action === "apply"
 ? `${label}: activado manualmente`
 : action === "revert"
 ? `${label}: revertido manualmente`
 : `${label}: volvió a horario automático`;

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
 details: { action, status: nextStatus, ruleId: rule.id },
 ip: getClientIp(request),
 });

 return NextResponse.json({ ok: true, ruleId: saved.id, status: saved.status });
 } catch (e) {
 return NextResponse.json(
 { error: e instanceof Error ? e.message : "Error" },
 { status: 500 }
 );
 }
}
