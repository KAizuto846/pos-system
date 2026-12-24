import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { logAudit, getClientIp } from "@/lib/audit";

// Escape del modal de apertura de caja:
// - GET (cualquier usuario autenticado): { enabled, keyword } — el modal consulta
//   si puede mostrar el desbloqueo por palabra clave.
// - PUT (solo ADMIN): { enabled, keyword? } — configura la función.
const KEY_ENABLED = "cashEscapeEnabled";
const KEY_WORD = "cashEscapeKeyword";
const MIN_LEN = 3;
const MAX_LEN = 40;

export async function GET() {
 try {
 const session = await auth();
 if (!session?.user) {
 return Response.json({ error: "No autorizado" }, { status: 401 });
 }
 // Solo ADMIN: la palabra clave no debe viajar a cajeros/ayudantes (se valida
 // en el servidor con POST /api/cash-opening/escape).
 if (session.user.role !== "ADMIN") {
 return Response.json({ error: "Solo administradores" }, { status: 403 });
 }
 const [enabledRow, wordRow] = await Promise.all([
 prisma.appSetting.findUnique({ where: { key: KEY_ENABLED } }),
 prisma.appSetting.findUnique({ where: { key: KEY_WORD } }),
 ]);
 return Response.json({
 enabled: enabledRow?.value === "true",
 keyword: enabledRow?.value === "true" ? wordRow?.value ?? "" : "",
 });
 } catch (e) {
 console.error("Error GET /api/cash-escape:", e);
 return Response.json({ error: "Error interno" }, { status: 500 });
 }
}

export async function PUT(request: Request) {
 try {
 const session = await auth();
 if (!session?.user || session.user.role !== "ADMIN") {
 return Response.json({ error: "Solo administradores" }, { status: 403 });
 }

 const body = (await request.json().catch(() => null)) as
 | { enabled?: unknown; keyword?: unknown }
 | null;
 if (!body || typeof body.enabled !== "boolean") {
 return Response.json({ error: "Datos inválidos" }, { status: 400 });
 }

 let keyword = typeof body.keyword === "string" ? body.keyword.trim() : "";

 if (body.enabled) {
 // Al activar se exige una palabra válida; al editar se valida igual.
 if (keyword.length < MIN_LEN || keyword.length > MAX_LEN) {
 return Response.json(
 { error: `La palabra clave debe tener entre ${MIN_LEN} y ${MAX_LEN} caracteres` },
 { status: 400 }
 );
 }
 if (/\s/.test(keyword)) {
 return Response.json(
 { error: "La palabra clave no puede contener espacios" },
 { status: 400 }
 );
 }
 await prisma.appSetting.upsert({
 where: { key: KEY_WORD },
 create: { key: KEY_WORD, value: keyword },
 update: { value: keyword },
 });
 } else {
 keyword = "";
 }

 await prisma.appSetting.upsert({
 where: { key: KEY_ENABLED },
 create: { key: KEY_ENABLED, value: String(body.enabled) },
 update: { key: KEY_ENABLED, value: String(body.enabled) },
 });

 void logAudit({
 userId: Number(session.user.id),
 userName: session.user.name,
 userRole: session.user.role,
 action: "update",
 entity: "settings",
 entityId: null,
 description: `Escape de apertura de caja: ${body.enabled ? "activado" : "desactivado"}`,
 details: { enabled: body.enabled, keywordLength: keyword.length },
 ip: getClientIp(request),
 });

 return Response.json({ ok: true, enabled: body.enabled });
 } catch (e) {
 console.error("Error PUT /api/cash-escape:", e);
 return Response.json({ error: "Error interno" }, { status: 500 });
 }
}
