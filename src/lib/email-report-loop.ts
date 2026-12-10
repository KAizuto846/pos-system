// Loop de reportes automáticos por correo: revisa cada 10 minutos si
// toca enviar (según frecuencia configurada en AppSetting) y manda el
// reporte de cortes de turno con CSV + PNG adjuntos.
// Corre dentro del servidor Next via instrumentation.ts.

let started = false;

export function startEmailReportLoop(): void {
 if (started) return;
 started = true;

 const CHECK_MS = 10 * 60 * 1000; // 10 min
 let running = false;

 const tick = async () => {
 if (running) return;
 running = true;
 try {
 const { getEmailReportConfig, isDue } = await import("./email-reports");
 const { sendShiftReportEmail } = await import("./shift-report-email");

 const cfg = await getEmailReportConfig();
 if (!isDue(cfg)) return;

 const to = new Date();
 const from = new Date(to.getTime() - cfg.periodDays * 864e5);
 const result = await sendShiftReportEmail(from, to, cfg);
 if (result.ok && result.sent > 0) {
 console.log(
 `[email-reports] Enviado a ${cfg.to}: ${result.sent} destinatario(s), periodo ${from.toISOString().slice(0, 10)} → ${to.toISOString().slice(0, 10)}`
 );
 } else if (!result.ok) {
 console.error(`[email-reports] Fallo el envío: ${result.error}`);
 }
 } catch (e) {
 console.error("[email-reports] Error en el loop:", e);
 } finally {
 running = false;
 }
 };

 // Primera revisión 2 min después de arrancar, luego cada 10 min
 setTimeout(() => { void tick(); }, 2 * 60 * 1000);
 setInterval(() => { void tick(); }, CHECK_MS);
 console.log("[email-reports] Loop iniciado (revisión cada 10 min)");
}
