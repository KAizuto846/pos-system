import { auth } from "@/lib/auth";
import { getEmailReportConfig, saveEmailReportConfig, isDue } from "@/lib/email-reports";
import { sendShiftReportEmail } from "@/lib/shift-report-email";
import { getOrderEmailTo, saveOrderEmailTo } from "@/lib/order-email";
import { logAudit, getClientIp } from "@/lib/audit";

// GET: configuración actual (sin la contraseña en claro)
export async function GET() {
 try {
 const session = await auth();
 if (!session?.user || session.user.role !== "ADMIN") {
 return Response.json({ error: "Solo el administrador" }, { status: 403 });
 }
 const cfg = await getEmailReportConfig();
 const orderEmailTo = await getOrderEmailTo();
 return Response.json({
 ...cfg,
 smtpPass: cfg.smtpPass ? "••••••••" : "",
 hasPassword: Boolean(cfg.smtpPass),
 dueNow: isDue(cfg),
 orderEmailTo,
 });
 } catch (error) {
 console.error("email-reports GET error:", error);
 return Response.json({ error: "Error al leer configuración" }, { status: 500 });
 }
}

// PUT: guardar configuración
export async function PUT(request: Request) {
 try {
 const session = await auth();
 if (!session?.user || session.user.role !== "ADMIN") {
 return Response.json({ error: "Solo el administrador" }, { status: 403 });
 }

 const body = await request.json();
 const patch: Parameters<typeof saveEmailReportConfig>[0] = {};
 if (body.enabled !== undefined) patch.enabled = Boolean(body.enabled);
 if (body.to !== undefined) patch.to = String(body.to).trim();
 if (body.smtpHost !== undefined) patch.smtpHost = String(body.smtpHost).trim();
 if (body.smtpPort !== undefined) patch.smtpPort = parseInt(body.smtpPort) || 465;
 if (body.smtpUser !== undefined) patch.smtpUser = String(body.smtpUser).trim();
 if (body.smtpPass) patch.smtpPass = String(body.smtpPass);
 if (body.freq !== undefined && ["daily", "weekly", "hours"].includes(body.freq)) patch.freq = body.freq;
 if (body.hours !== undefined) patch.hours = Math.max(1, parseInt(body.hours) || 12);
 if (body.weekday !== undefined) patch.weekday = Math.min(6, Math.max(0, parseInt(body.weekday) || 0));
 if (body.sendTime !== undefined && /^\d{2}:\d{2}$/.test(body.sendTime)) patch.sendTime = body.sendTime;
 if (body.periodDays !== undefined) patch.periodDays = Math.min(90, Math.max(1, parseInt(body.periodDays) || 1));

 await saveEmailReportConfig(patch);
 if (body.orderEmailTo !== undefined) await saveOrderEmailTo(String(body.orderEmailTo).trim());

 await logAudit({
 userId: Number(session.user.id),
 userName: session.user.name,
 userRole: session.user.role,
 action: "UPDATE",
 entity: "EmailReportConfig",
 description: "Configuración de reportes por correo actualizada",
 details: JSON.stringify({ ...patch, smtpPass: patch.smtpPass ? "***" : undefined }),
 ip: getClientIp(request),
 });

 return Response.json({ ok: true });
 } catch (error) {
 console.error("email-reports PUT error:", error);
 return Response.json({ error: "Error al guardar configuración" }, { status: 500 });
 }
}

// POST: action=test (envío de prueba del periodo configurado) | action=send-now
export async function POST(request: Request) {
 try {
 const session = await auth();
 if (!session?.user || session.user.role !== "ADMIN") {
 return Response.json({ error: "Solo el administrador" }, { status: 403 });
 }

 const body = await request.json().catch(() => ({}));
 const action = body.action || "test";
 const cfg = await getEmailReportConfig();

 if (!cfg.to || !cfg.smtpUser || !cfg.smtpPass) {
 return Response.json({ error: "Completa el correo destino y las credenciales SMTP primero" }, { status: 400 });
 }

 let from: Date;
 let to: Date;
 if (action === "test-range" && body.from && body.to) {
 from = new Date(body.from + "T00:00:00");
 to = new Date(body.to + "T23:59:59");
 } else {
 to = new Date();
 from = new Date(to.getTime() - cfg.periodDays * 864e5);
 }

 const result = await sendShiftReportEmail(from, to, cfg);
 if (!result.ok) {
 return Response.json({ error: result.error }, { status: 500 });
 }
 if (result.sent === 0) {
 return Response.json({ ok: true, sent: 0, message: "No hubo cortes de turno en ese periodo — no se envió nada" });
 }

 await logAudit({
 userId: Number(session.user.id),
 userName: session.user.name,
 userRole: session.user.role,
 action: "CREATE",
 entity: "EmailReport",
 description: `Reporte de turnos enviado a ${cfg.to}`,
 details: `Periodo ${from.toLocaleDateString("es-MX")} – ${to.toLocaleDateString("es-MX")}`,
 ip: getClientIp(request),
 });

 return Response.json({ ok: true, sent: result.sent });
 } catch (error) {
 console.error("email-reports POST error:", error);
 return Response.json({ error: "Error al enviar: revisa la configuración SMTP" }, { status: 500 });
 }
}
