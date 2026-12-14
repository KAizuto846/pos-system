import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getTaxRules, invalidateTaxRuleCache, parseTaxConditions, type TaxCondition } from "@/lib/tax-rule";
import { logAudit, getClientIp } from "@/lib/audit";

// GET /api/tax/config - todas las reglas + historial (solo admin)
// PUT /api/tax/config - guarda UNA regla (crear si no trae id, actualizar si lo trae) o todas si trae rules[]
// DELETE /api/tax/config?id=123 - borra una regla (solo admin)

const SCOPES = ["ALL", "SUPPLIER", "DEPARTMENT", "MIN_PRICE"] as const;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function cleanConditions(raw: unknown): TaxCondition[] {
 try {
 const parsed = typeof raw === "string" ? JSON.parse(raw || "[]") : raw;
 if (!Array.isArray(parsed)) return [];
 return parsed
 .filter((c: unknown) => c && typeof c === "object" && typeof (c as { type?: unknown }).type === "string")
 .map((c) => ({ type: String((c as { type: string }).type), value: String((c as { value?: unknown }).value ?? "") }))
 .slice(0, 10);
 } catch {
 return [];
 }
}

function parseRuleBody(body: Record<string, unknown>, fallbackSortOrder: number) {
 const percentage = Number(body.percentage);
 if (!Number.isFinite(percentage) || percentage < 0 || percentage > 1000) {
 throw new Error("El porcentaje debe estar entre 0 y 1000");
 }
 const applyTime = TIME_RE.test(String(body.applyTime || "")) ? String(body.applyTime) : "20:00";
 const endTimeRaw = String(body.endTime || "").trim();
 const endTime = endTimeRaw && TIME_RE.test(endTimeRaw) ? endTimeRaw : "";
 let durationHours: number | null = null;
 if (body.durationHours != null && body.durationHours !== "") {
 const d = Number(body.durationHours);
 if (Number.isFinite(d) && d > 0 && d <= 720) durationHours = d;
 }
 const scope = (SCOPES as readonly string[]).includes(String(body.scope)) ? String(body.scope) : "ALL";
 let scopeValue: number | null = null;
 if (scope === "MIN_PRICE") scopeValue = Math.max(0, Number(body.scopeValue) || 0);
 else if (scope === "SUPPLIER" || scope === "DEPARTMENT") scopeValue = Number(body.scopeValue) || null;
 const id = Number(body.id);
 const sortOrder = Number.isFinite(Number(body.sortOrder)) && body.sortOrder != null && body.sortOrder !== "" ? Number(body.sortOrder) : fallbackSortOrder;
 // Redondeo: default true (ceil al entero, comportamiento histórico).
 // roundAmount === false => precio con impuesto exacto a 2 decimales.
 const roundAmount = body.roundAmount === undefined ? true : Boolean(body.roundAmount);
 return {
 id: Number.isFinite(id) && id > 0 ? id : null,
 name: String(body.name || "").trim(),
 percentage,
 applyTime,
 endTime,
 scope,
 scopeValue,
 durationHours,
 roundAmount,
 taxConditions: JSON.stringify(cleanConditions(body.taxConditions)),
 active: Boolean(body.active),
 sortOrder,
 };
}

async function requireAdmin() {
 const session = await auth();
 if (!session?.user) return { error: NextResponse.json({ error: "No autorizado" }, { status: 401 }) };
 if (session.user.role !== "ADMIN") return { error: NextResponse.json({ error: "Solo administradores" }, { status: 403 }) };
 return { session };
}

export async function GET() {
 try {
 const gate = await requireAdmin();
 if ("error" in gate) return gate.error;
 const rules = await getTaxRules();
 const ruleStates = rules.map((rule) => ({
 id: rule.id,
 name: rule.name,
 percentage: rule.percentage,
 applyTime: rule.applyTime,
 endTime: rule.endTime,
 scope: rule.scope,
 scopeValue: rule.scopeValue,
 durationHours: rule.durationHours,
 roundAmount: rule.roundAmount,
 forcedUntil: rule.forcedUntil,
 taxConditions: rule.taxConditions,
 active: rule.active,
 status: rule.status,
 sortOrder: rule.sortOrder,
 lastRevertAt: rule.lastRevertAt,
 }));

 const affected: Record<number, number> = {};
 await Promise.all(rules.map(async (rule) => {
 if (!rule.active) { affected[rule.id] = 0; return; }
 if (rule.scope === "SUPPLIER") affected[rule.id] = await prisma.product.count({ where: { supplierId: rule.scopeValue ?? -1 } });
 else if (rule.scope === "DEPARTMENT") affected[rule.id] = await prisma.product.count({ where: { departmentId: rule.scopeValue ?? -1 } });
 else if (rule.scope === "MIN_PRICE") affected[rule.id] = await prisma.product.count({ where: { price: { gte: rule.scopeValue ?? 0 } } });
 else affected[rule.id] = await prisma.product.count();
 }));

 const history = await prisma.taxLog.findMany({ orderBy: { at: "desc" }, take: 80 });
 return NextResponse.json({
 rules: ruleStates,
 rule: ruleStates[0] ?? null,
 affected,
 history: history.map((h) => ({ id: h.id, ruleId: h.ruleId, action: h.action, userName: h.userName, note: h.note, at: h.at })),
 });
 } catch (e) {
 return NextResponse.json({ error: e instanceof Error ? e.message : "Error" }, { status: 500 });
 }
}

export async function PUT(request: Request) {
 try {
 const gate = await requireAdmin();
 if ("error" in gate) return gate.error;
 const session = gate.session;
 const body = await request.json();
 const existing = await getTaxRules();
 const maxSort = existing.reduce((max, r) => Math.max(max, r.sortOrder), 0);

 const saveOne = async (input: Record<string, unknown>, fallbackSortOrder: number) => {
 const data = parseRuleBody(input, fallbackSortOrder);
 const { id, ...rest } = data;
 if (id) {
 const current = existing.find((r) => r.id === id);
 if (!current) throw new Error(`La regla ${id} ya no existe`);
 const saved = await prisma.taxRule.update({ where: { id }, data: { ...rest, status: current.status } });
 await prisma.taxLog.create({ data: { ruleId: saved.id, action: "config", userName: session.user.name || session.user.email || "Admin", note: `Config: ${saved.name || "Impuesto"} +${saved.percentage}% desde ${saved.applyTime}${saved.endTime ? ` hasta ${saved.endTime}` : ""} (${saved.scope}${saved.scopeValue != null ? `:${saved.scopeValue}` : ""})` } });
 return saved;
 }
 const saved = await prisma.taxRule.create({ data: rest });
 await prisma.taxLog.create({ data: { ruleId: saved.id, action: "config", userName: session.user.name || session.user.email || "Admin", note: `Config: ${saved.name || "Impuesto"} +${saved.percentage}% desde ${saved.applyTime}${saved.endTime ? ` hasta ${saved.endTime}` : ""} (${saved.scope}${saved.scopeValue != null ? `:${saved.scopeValue}` : ""})` } });
 return saved;
 };

 const savedRules: Array<{ id: number }> = [];
 if (Array.isArray(body.rules)) {
 for (let i = 0; i < body.rules.length; i++) {
 savedRules.push(await saveOne(body.rules[i] as Record<string, unknown>, maxSort + i + 1));
 }
 } else {
 savedRules.push(await saveOne(body as Record<string, unknown>, maxSort + 1));
 }

 invalidateTaxRuleCache();
 void logAudit({
 userId: parseInt(session.user.id, 10),
 userName: session.user.name,
 userRole: session.user.role,
 action: "update",
 entity: "tax",
 entityId: savedRules[0]?.id ?? 0,
 description: `Impuestos configurados (${savedRules.length})`,
 details: { rules: savedRules.map((r) => r.id) },
 ip: getClientIp(request),
 });
 return NextResponse.json({ ok: true, rules: savedRules });
 } catch (e) {
 return NextResponse.json({ error: e instanceof Error ? e.message : "Error" }, { status: 400 });
 }
}

export async function DELETE(request: Request) {
 try {
 const gate = await requireAdmin();
 if ("error" in gate) return gate.error;
 const session = gate.session;
 const id = Number(new URL(request.url).searchParams.get("id"));
 if (!Number.isFinite(id) || id <= 0) return NextResponse.json({ error: "Falta el id de la regla" }, { status: 400 });
 const rule = await prisma.taxRule.findUnique({ where: { id } });
 if (!rule) return NextResponse.json({ error: "La regla ya no existe" }, { status: 404 });
 await prisma.taxLog.create({ data: { ruleId: id, action: "config", userName: session.user.name || session.user.email || "Admin", note: `Regla eliminada: ${rule.name || "Impuesto"} +${rule.percentage}%` } });
 await prisma.taxRule.delete({ where: { id } });
 invalidateTaxRuleCache();
 return NextResponse.json({ ok: true });
 } catch (e) {
 return NextResponse.json({ error: e instanceof Error ? e.message : "Error" }, { status: 500 });
 }
}
