import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { logAudit, getClientIp } from "@/lib/audit";
import { validateRecurrence, type RecurrenceKind } from "@/lib/calendar-recurrence";

// Calendario compartido: tareas y recordatorios de usuario a usuario.
// - GET ?from=&to=&mine=1 → eventos en el rango (visibles para todos)
// - POST { title, description, date, type, assignedToId? } → crea
// - PATCH /:id { done?, title?, description?, date?, assignedToId? } → actualiza
// - DELETE /:id → borra (solo el creador o ADMIN)

export async function GET(request: Request) {
 try {
 const session = await auth();
 if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });

 const { searchParams } = new URL(request.url);
 const from = searchParams.get("from");
 const to = searchParams.get("to");
 const mine = searchParams.get("mine") === "1";
 const userId = Number(session.user.id);

 const events = await prisma.calendarEvent.findMany({
 where: {
 ...(from && to ? { date: { gte: new Date(from), lte: new Date(to) } } : {}),
 ...(mine ? { OR: [{ assignedToId: userId }, { createdById: userId }] } : {}),
 },
 include: {
 createdBy: { select: { id: true, name: true } },
 assignedTo: { select: { id: true, name: true } },
 supplier: { select: { id: true, name: true } },
 },
 orderBy: { date: "asc" },
 });

 return Response.json({ events });
 } catch (e) {
 console.error("calendar GET:", e);
 return Response.json({ error: "Error al cargar el calendario" }, { status: 500 });
 }
}

export async function POST(request: Request) {
 try {
 const session = await auth();
 if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });

 const body = (await request.json().catch(() => null)) as {
 title?: string;
 description?: string;
 date?: string;
 type?: string;
 assignedToId?: number | null;
 supplierId?: number | null;
 recurrenceKind?: string;
 recurrenceInterval?: number | null;
 recurrenceWeekday?: number | null;
 recurrenceDayOfMonth?: number | null;
 recurrenceUntil?: string | null;
 notifyUntilDone?: boolean;
 notifyChannels?: string;
 } | null;

 const title = body?.title?.trim() || "";
 if (!title) return Response.json({ error: "Escribe un título" }, { status: 400 });
 const date = body?.date ? new Date(body.date) : null;
 if (!date || isNaN(date.getTime())) {
 return Response.json({ error: "Fecha inválida" }, { status: 400 });
 }
 const type = body?.type === "task" ? "task" : "reminder";

 // Recurrencia (§3.2): validar antes de crear la serie. Un intervalo 0 o una
 // fecha pasada se rechazan con 400 y no se crea nada.
 const recurrenceKind = (body?.recurrenceKind || "none") as RecurrenceKind;
 const recurrenceInterval = body?.recurrenceInterval != null ? Number(body.recurrenceInterval) : null;
 const recurrenceWeekday = body?.recurrenceWeekday != null ? Number(body.recurrenceWeekday) : null;
 const recurrenceDayOfMonth = body?.recurrenceDayOfMonth != null ? Number(body.recurrenceDayOfMonth) : null;
 const recurrenceUntil = body?.recurrenceUntil ? new Date(body.recurrenceUntil) : null;
 const recurrenceError = validateRecurrence({
 kind: recurrenceKind,
 date,
 interval: recurrenceInterval,
 weekday: recurrenceWeekday,
 dayOfMonth: recurrenceDayOfMonth,
 until: recurrenceUntil,
 });
 if (recurrenceError) {
 return Response.json({ error: recurrenceError }, { status: 400 });
 }

 // Un evento que no se repite también necesita su ocurrencia: es lo que
 // sostiene el recordatorio insistente (§3.3) y el estado «hecho» por fecha.
 const singleOccurrence = recurrenceKind === "none" ? [{ scheduledAt: date, originalScheduledAt: date }] : undefined;

 const created = await prisma.calendarEvent.create({
 data: {
 title,
 description: body?.description?.trim() || "",
 date,
 type,
 createdById: Number(session.user.id),
 assignedToId: body?.assignedToId ? Number(body.assignedToId) : null,
 supplierId: body?.supplierId ? Number(body.supplierId) : null,
 recurrenceKind,
 recurrenceInterval,
 recurrenceWeekday,
 recurrenceDayOfMonth,
 recurrenceUntil,
 notifyUntilDone: body?.notifyUntilDone !== false,
 notifyChannels: typeof body?.notifyChannels === "string" && body.notifyChannels.trim() ? body.notifyChannels.trim().slice(0, 60) : "inapp",
 ...(singleOccurrence ? { occurrences: { create: singleOccurrence } } : {}),
 },
 include: {
 createdBy: { select: { id: true, name: true } },
 assignedTo: { select: { id: true, name: true } },
 supplier: { select: { id: true, name: true } },
 },
 });

 void logAudit({
 userId: Number(session.user.id),
 userName: session.user.name,
 userRole: session.user.role,
 action: "create",
 entity: "calendarEvent",
 entityId: created.id,
 description: `Evento de calendario creado: ${title}`,
 details: { date: date.toISOString(), type, assignedToId: body?.assignedToId ?? null },
 ip: getClientIp(request),
 });

 return Response.json(created, { status: 201 });
 } catch (e) {
 console.error("calendar POST:", e);
 return Response.json({ error: "Error al crear el evento" }, { status: 500 });
 }
}

export async function PATCH(request: Request) {
 try {
 const session = await auth();
 if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });

 const url = new URL(request.url);
 const id = Number(url.searchParams.get("id"));
 if (!Number.isFinite(id) || id <= 0) {
 return Response.json({ error: "id inválido" }, { status: 400 });
 }

 const body = (await request.json().catch(() => null)) as {
 done?: boolean;
 title?: string;
 description?: string;
 date?: string;
 assignedToId?: number | null;
 } | null;
 if (!body) return Response.json({ error: "Cuerpo inválido" }, { status: 400 });

 const data: Record<string, unknown> = {};
 if (typeof body.done === "boolean") data.done = body.done;
 if (typeof body.title === "string" && body.title.trim()) data.title = body.title.trim();
 if (typeof body.description === "string") data.description = body.description.trim();
 if (body.date) {
 const d = new Date(body.date);
 if (isNaN(d.getTime())) return Response.json({ error: "Fecha inválida" }, { status: 400 });
 data.date = d;
 }
 if (body.assignedToId !== undefined) {
 data.assignedToId = body.assignedToId ? Number(body.assignedToId) : null;
 }

 const updated = await prisma.calendarEvent.update({
 where: { id },
 data,
 include: {
 createdBy: { select: { id: true, name: true } },
 assignedTo: { select: { id: true, name: true } },
 supplier: { select: { id: true, name: true } },
 },
 });

 return Response.json(updated);
 } catch (e) {
 console.error("calendar PATCH:", e);
 return Response.json({ error: "Error al actualizar el evento" }, { status: 500 });
 }
}

export async function DELETE(request: Request) {
 try {
 const session = await auth();
 if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
 const url = new URL(request.url);
 const id = Number(url.searchParams.get("id"));
 if (!Number.isFinite(id) || id <= 0) {
 return Response.json({ error: "id inválido" }, { status: 400 });
 }

 const event = await prisma.calendarEvent.findUnique({ where: { id } });
 if (!event) return Response.json({ error: "Evento no encontrado" }, { status: 404 });
 // Solo el creador o ADMIN puede borrar
 if (event.createdById !== Number(session.user.id) && session.user.role !== "ADMIN") {
 return Response.json({ error: "Solo el creador o un administrador puede borrarlo" }, { status: 403 });
 }

 await prisma.calendarEvent.delete({ where: { id } });
 void logAudit({
 userId: Number(session.user.id),
 userName: session.user.name,
 userRole: session.user.role,
 action: "delete",
 entity: "calendarEvent",
 entityId: id,
 description: `Evento de calendario eliminado: ${event.title}`,
 ip: getClientIp(request),
 });
 return Response.json({ ok: true });
 } catch (e) {
 console.error("calendar DELETE:", e);
 return Response.json({ error: "Error al eliminar el evento" }, { status: 500 });
 }
}
