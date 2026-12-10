import nodemailer from "nodemailer";
import { prisma } from "@/lib/db";

// Configuración del reporte automático por correo, guardada en AppSetting.
// Claves:
//   email_report.enabled    "true" | "false"
//   email_report.to         destino (ej. "riz@gmail.com" o lista separada por comas)
//   email_report.smtp_host  "smtp.gmail.com"
//   email_report.smtp_port  "465" (SSL) | "587" (TLS)
//   email_report.smtp_user  cuenta que envía
//   email_report.smtp_pass  contraseña de aplicación (Gmail: 16 caracteres)
//   email_report.freq       "daily" | "weekly" | "hours"
//   email_report.hours      cada cuántas horas (si freq=hours)
//   email_report.weekday    0-6 (dom=0) si freq=weekly
//   email_report.send_time  "HH:MM" hora del envío (daily/weekly)
//   email_report.period_days días hacia atrás que cubre el reporte (1=hoy/ayer)
//   email_report.last_sent  fecha del último envío (ISO)

export interface EmailReportConfig {
 enabled: boolean;
 to: string;
 smtpHost: string;
 smtpPort: number;
 smtpUser: string;
 smtpPass: string;
 freq: "daily" | "weekly" | "hours";
 hours: number;
 weekday: number;
 sendTime: string;
 periodDays: number;
 lastSent: string | null;
}

const KEYS = {
 enabled: "email_report.enabled",
 to: "email_report.to",
 smtpHost: "email_report.smtp_host",
 smtpPort: "email_report.smtp_port",
 smtpUser: "email_report.smtp_user",
 smtpPass: "email_report.smtp_pass",
 freq: "email_report.freq",
 hours: "email_report.hours",
 weekday: "email_report.weekday",
 sendTime: "email_report.send_time",
 periodDays: "email_report.period_days",
 lastSent: "email_report.last_sent",
} as const;

export async function getEmailReportConfig(): Promise<EmailReportConfig> {
 const rows = await prisma.appSetting.findMany({
 where: { key: { startsWith: "email_report." } },
 });
 const map = new Map(rows.map((r) => [r.key, r.value]));
 return {
 enabled: map.get(KEYS.enabled) === "true",
 to: map.get(KEYS.to) || "",
 smtpHost: map.get(KEYS.smtpHost) || "smtp.gmail.com",
 smtpPort: parseInt(map.get(KEYS.smtpPort) || "465") || 465,
 smtpUser: map.get(KEYS.smtpUser) || "",
 smtpPass: map.get(KEYS.smtpPass) || "",
 freq: (map.get(KEYS.freq) as EmailReportConfig["freq"]) || "daily",
 hours: parseInt(map.get(KEYS.hours) || "12") || 12,
 weekday: parseInt(map.get(KEYS.weekday) || "1"),
 sendTime: map.get(KEYS.sendTime) || "22:00",
 periodDays: parseInt(map.get(KEYS.periodDays) || "1") || 1,
 lastSent: map.get(KEYS.lastSent) || null,
 };
}

export async function saveEmailReportConfig(patch: Partial<EmailReportConfig>): Promise<void> {
 const entries: { key: string; value: string }[] = [];
 if (patch.enabled !== undefined) entries.push({ key: KEYS.enabled, value: String(patch.enabled) });
 if (patch.to !== undefined) entries.push({ key: KEYS.to, value: patch.to });
 if (patch.smtpHost !== undefined) entries.push({ key: KEYS.smtpHost, value: patch.smtpHost });
 if (patch.smtpPort !== undefined) entries.push({ key: KEYS.smtpPort, value: String(patch.smtpPort) });
 if (patch.smtpUser !== undefined) entries.push({ key: KEYS.smtpUser, value: patch.smtpUser });
 if (patch.smtpPass !== undefined && patch.smtpPass !== "") entries.push({ key: KEYS.smtpPass, value: patch.smtpPass });
 if (patch.freq !== undefined) entries.push({ key: KEYS.freq, value: patch.freq });
 if (patch.hours !== undefined) entries.push({ key: KEYS.hours, value: String(patch.hours) });
 if (patch.weekday !== undefined) entries.push({ key: KEYS.weekday, value: String(patch.weekday) });
 if (patch.sendTime !== undefined) entries.push({ key: KEYS.sendTime, value: patch.sendTime });
 if (patch.periodDays !== undefined) entries.push({ key: KEYS.periodDays, value: String(patch.periodDays) });
 if (patch.lastSent !== undefined) entries.push({ key: KEYS.lastSent, value: patch.lastSent ?? "" });

 for (const e of entries) {
 await prisma.appSetting.upsert({
 where: { key: e.key },
 update: { value: e.value ?? "" },
 create: { key: e.key, value: e.value ?? "" },
 });
 }
}

export async function createTransporter(cfg: EmailReportConfig) {
 return nodemailer.createTransport({
 host: cfg.smtpHost,
 port: cfg.smtpPort,
 secure: cfg.smtpPort === 465,
 auth: { user: cfg.smtpUser, pass: cfg.smtpPass },
 });
}

// ¿Toca enviar? Según frecuencia y último envío.
export function isDue(cfg: EmailReportConfig, now = new Date()): boolean {
 if (!cfg.enabled || !cfg.to || !cfg.smtpUser || !cfg.smtpPass) return false;
 const last = cfg.lastSent ? new Date(cfg.lastSent) : null;
 const lastMs = last && !isNaN(last.getTime()) ? last.getTime() : 0;

 if (cfg.freq === "hours") {
 return Date.now() - lastMs >= cfg.hours * 3600 * 1000;
 }

 // daily / weekly: a la hora sendTime, y no enviado ya hoy (o esta semana)
 const [h, m] = cfg.sendTime.split(":").map(Number);
 const scheduled = new Date(now);
 scheduled.setHours(h || 0, m || 0, 0, 0);
 if (now < scheduled) return false; // aún no llega la hora
 if (cfg.freq === "weekly") {
 if (now.getDay() !== cfg.weekday) return false;
 return (last ? last.getTime() : 0) < scheduled.getTime();
 }
 // daily: no enviado después de la hora programada de hoy
 return (last ? last.getTime() : 0) < scheduled.getTime();
}
