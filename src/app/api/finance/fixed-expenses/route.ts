import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { logAudit, getClientIp } from "@/lib/audit";

// CRUD de gastos fijos recurrentes (renta, luz, sueldo...).
// Solo ADMIN puede modificarlos; cualquier usuario autenticado puede leerlos.

export async function GET() {
 try {
 const session = await auth();
 if (!session?.user) {
 return Response.json({ error: "No autorizado" }, { status: 401 });
 }

 const items = await prisma.fixedExpense.findMany({
 orderBy: [{ active: "desc" }, { name: "asc" }],
 });

 return Response.json({ items });
 } catch (error) {
 console.error("FixedExpense GET error:", error);
 return Response.json({ error: "Error al obtener gastos fijos" }, { status: 500 });
 }
}

export async function POST(request: Request) {
 try {
 const session = await auth();
 if (!session?.user || session.user.role !== "ADMIN") {
 return Response.json({ error: "Solo el administrador puede modificar gastos fijos" }, { status: 403 });
 }

 const body = await request.json();
 const name = String(body.name || "").trim();
 const amount = parseFloat(body.amount);
 const paymentDay = parseInt(body.paymentDay) || 1;
 const frequency = body.frequency === "WEEKLY" ? "WEEKLY" : "MONTHLY";

 if (!name || !Number.isFinite(amount) || amount <= 0) {
 return Response.json({ error: "Nombre y monto mayor a 0 son obligatorios" }, { status: 400 });
 }
 if (frequency === "MONTHLY" && (paymentDay < 1 || paymentDay > 31)) {
 return Response.json({ error: "Día de pago debe ser 1-31" }, { status: 400 });
 }

 const item = await prisma.fixedExpense.create({
 data: {
 name,
 amount,
 paymentDay: frequency === "WEEKLY" ? 0 : paymentDay,
 frequency,
 userId: Number(session.user.id),
 },
 });

 await logAudit({
 userId: Number(session.user.id),
 userName: session.user.name,
 userRole: session.user.role,
 action: "CREATE",
 entity: "FixedExpense",
 entityId: item.id,
 description: `Gasto fijo: ${name}`,
 details: `Gasto fijo: ${name} = $${amount.toFixed(2)} (${frequency}${frequency === "MONTHLY" ? `, día ${paymentDay}` : ""})`,
 ip: getClientIp(request),
 });

 return Response.json({ item }, { status: 201 });
 } catch (error) {
 console.error("FixedExpense POST error:", error);
 return Response.json({ error: "Error al crear gasto fijo" }, { status: 500 });
 }
}

export async function PATCH(request: Request) {
 try {
 const session = await auth();
 if (!session?.user || session.user.role !== "ADMIN") {
 return Response.json({ error: "Solo el administrador puede modificar gastos fijos" }, { status: 403 });
 }

 const body = await request.json();
 const id = parseInt(body.id);
 if (!id) return Response.json({ error: "Falta id" }, { status: 400 });

 // Toggle de estado (activar/desactivar) o edición completa
 const data: { name?: string; amount?: number; paymentDay?: number; active?: boolean } = {};
 if (body.name !== undefined) data.name = String(body.name).trim();
 if (body.amount !== undefined) {
 const a = parseFloat(body.amount);
 if (!Number.isFinite(a) || a <= 0) return Response.json({ error: "Monto inválido" }, { status: 400 });
 data.amount = a;
 }
 if (body.paymentDay !== undefined) {
 const d = parseInt(body.paymentDay);
 if (d < 0 || d > 31) return Response.json({ error: "Día inválido" }, { status: 400 });
 data.paymentDay = d;
 }
 if (body.active !== undefined) data.active = Boolean(body.active);

 const item = await prisma.fixedExpense.update({ where: { id }, data });

 await logAudit({
 userId: Number(session.user.id),
 userName: session.user.name,
 userRole: session.user.role,
 action: "UPDATE",
 entity: "FixedExpense",
 entityId: id,
 description: `Gasto fijo actualizado: ${item.name}`,
 details: `Gasto fijo actualizado: ${item.name} (activo=${item.active})`,
 ip: getClientIp(request),
 });

 return Response.json({ item });
 } catch (error) {
 console.error("FixedExpense PATCH error:", error);
 return Response.json({ error: "Error al actualizar gasto fijo" }, { status: 500 });
 }
}

export async function DELETE(request: Request) {
 try {
 const session = await auth();
 if (!session?.user || session.user.role !== "ADMIN") {
 return Response.json({ error: "Solo el administrador puede eliminar gastos fijos" }, { status: 403 });
 }

 const { searchParams } = new URL(request.url);
 const id = parseInt(searchParams.get("id") || "");
 if (!id) return Response.json({ error: "Falta id" }, { status: 400 });

 const item = await prisma.fixedExpense.delete({ where: { id } });

 await logAudit({
 userId: Number(session.user.id),
 userName: session.user.name,
 userRole: session.user.role,
 action: "DELETE",
 entity: "FixedExpense",
 entityId: id,
 description: `Gasto fijo eliminado: ${item.name}`,
 details: `Gasto fijo eliminado: ${item.name}`,
 ip: getClientIp(request),
 });

 return Response.json({ ok: true });
 } catch (error) {
 console.error("FixedExpense DELETE error:", error);
 return Response.json({ error: "Error al eliminar gasto fijo" }, { status: 500 });
 }
}
