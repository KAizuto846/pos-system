import { MAIL } from "@/lib/palette";
import { prisma } from "@/lib/db";
import { svgToPng } from "@/lib/optional-sharp";
import {
 getEmailReportConfig, createTransporter, saveEmailReportConfig,
 type EmailReportConfig,
} from "@/lib/email-reports";

// Genera y envía el reporte de cortes de turno por correo.
// Adjunta: CSV (datos crudos) + PNG (tabla renderizada con sharp).
// El cuerpo del correo es HTML con la misma tabla.

const money = (n: number) =>
 "$" + (n || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

interface ShiftRow {
 id: number;
 user: { name: string; username: string } | null;
 startDate: Date;
 endDate: Date;
 totalSales: number;
 totalAmount: number;
 totalCost: number;
 netAmount: number;
 totalTax: number;
 openingAmount: number;
 cashDelivered: number | null;
 cashLeft: number | null;
 byPaymentMethod: string;
}

async function fetchShiftRows(from: Date, to: Date): Promise<ShiftRow[]> {
 return prisma.shiftReport.findMany({
 where: { startDate: { gte: from, lte: to } },
 include: { user: { select: { name: true, username: true } } },
 orderBy: [{ startDate: "asc" }, { userId: "asc" }],
 });
}

function parsePm(json: string): Record<string, { count: number; total: number }> {
 try {
 const raw = JSON.parse(json || "{}") as Record<string, { count: number; total: number }>;
 return raw;
 } catch {
 return {};
 }
}

function buildCsv(rows: ShiftRow[]): string {
 const header = [
 "Cajero", "Inicio", "Fin", "Ventas", "Monto total", "Costo", "Neto", "Impuestos",
 "Empezó con", "Entregó", "Dejó en caja", "Entregó+Dejó",
 "Métodos de pago",
 ].join(",");
 const lines = rows.map((r) => {
 const pms = Object.entries(parsePm(r.byPaymentMethod))
 .map(([n, d]) => `${n}: ${d.total.toFixed(2)} (${d.count})`)
 .join(" | ");
 return [
 `"${r.user?.name || r.user?.username || "N/A"}"`,
 r.startDate.toISOString(),
 r.endDate.toISOString(),
 r.totalSales,
 r.totalAmount.toFixed(2),
 r.totalCost.toFixed(2),
 r.netAmount.toFixed(2),
 (r.totalTax || 0).toFixed(2),
 (r.openingAmount || 0).toFixed(2),
 r.cashDelivered != null ? r.cashDelivered.toFixed(2) : "",
 r.cashLeft != null ? r.cashLeft.toFixed(2) : "",
 r.cashDelivered != null ? ((r.cashDelivered || 0) + (r.cashLeft || 0)).toFixed(2) : "",
 `"${pms}"`,
 ].join(",");
 });
 return "\uFEFF" + header + "\n" + lines.join("\n"); // BOM para Excel
}

// PNG de la tabla: SVG construido a mano → sharp → png. Sin navegador.
async function buildPng(rows: ShiftRow[]): Promise<Buffer | null> {
 const W = 1180;
 const rowH = 34;
 const headH = 46;
 const titleH = 56;
 const pmMax = 2; // métodos mostrados por fila
 const H = titleH + headH + rows.length * (rowH + (pmMax * 18 + 6)) + 20;

 const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
 const fmtDate = (d: Date) =>
 `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

 let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="Arial, sans-serif">
 <rect width="${W}" height="${H}" fill="${MAIL.surface}"/>
 <text x="24" y="36" font-size="20" font-weight="bold" fill="${MAIL.ink}">Reporte de Cortes de Turno</text>
 <text x="24" y="${titleH - 8}" font-size="12" fill="${MAIL.muted}">Generado ${fmtDate(new Date())}</text>
 <rect x="0" y="${titleH}" width="${W}" height="${headH}" fill="${MAIL.ink}"/>`;

 const cols = [
 { x: 20, label: "Cajero" },
 { x: 170, label: "Inicio" },
 { x: 290, label: "Fin" },
 { x: 445, label: "Ventas" },
 { x: 565, label: "Monto", right: true },
 { x: 665, label: "Impuestos", right: true },
 { x: 775, label: "Empezó", right: true },
 { x: 885, label: "Entregó", right: true },
 { x: 1000, label: "Dejó", right: true },
 { x: 1160, label: "Neto", right: true },
 ];
 for (const c of cols) {
 svg += `<text x="${c.x}" y="${titleH + 28}" font-size="13" font-weight="bold" fill="${MAIL.surface}" ${c.right ? `text-anchor="end"` : ""}>${esc(c.label)}</text>`;
 }

 let y = titleH + headH;
 for (const r of rows) {
 const bg = rows.indexOf(r) % 2 === 0 ? "${MAIL.bg}" : "${MAIL.surface}";
 svg += `<rect x="0" y="${y}" width="${W}" height="${rowH}" fill="${bg}"/>`;
 const cells = [
 { x: 20, v: r.user?.name || r.user?.username || "N/A", anchor: "" },
 { x: 170, v: fmtDate(r.startDate), anchor: "" },
 { x: 290, v: fmtDate(r.endDate), anchor: "" },
 { x: 445, v: String(r.totalSales), anchor: "" },
 { x: 565, v: money(r.totalAmount), anchor: "end" },
 { x: 665, v: money(r.totalTax || 0), anchor: "end" },
 { x: 775, v: money(r.openingAmount || 0), anchor: "end" },
 { x: 885, v: r.cashDelivered != null ? money(r.cashDelivered) : "—", anchor: "end" },
 { x: 1000, v: r.cashLeft != null ? money(r.cashLeft) : "—", anchor: "end" },
 { x: 1160, v: money(r.netAmount), anchor: "end" },
 ];
 for (const c of cells) {
 if (!c.v) continue;
 svg += `<text x="${c.x}" y="${y + 22}" font-size="12.5" fill="${MAIL.inkSoft}" ${c.anchor ? `text-anchor="${c.anchor}"` : ""}>${esc(c.v)}</text>`;
 }
 // métodos de pago (hasta 2) debajo
 const pms = Object.entries(parsePm(r.byPaymentMethod)).slice(0, pmMax);
 if (pms.length) {
 svg += `<text x="20" y="${y + rowH + 13}" font-size="10.5" fill="${MAIL.muted}">${esc("Pagos: " + pms.map(([n, d]) => `${n} ${money(d.total)} (${d.count})`).join(" · "))}</text>`;
 y += 18 * pms.length;
 }
 y += rowH;
 }

 svg += `</svg>`;
 return svgToPng(svg);
}

function buildHtml(rows: ShiftRow[], from: Date, to: Date): string {
 const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
 const body = rows.map((r) => {
 const pms = Object.entries(parsePm(r.byPaymentMethod))
 .map(([n, d]) => `${esc(n)}: ${money(d.total)} (${d.count})`)
 .join(" · ");
 return `<tr>
 <td style="padding:8px;border-bottom:1px solid ${MAIL.border}">${esc(r.user?.name || "N/A")}</td>
 <td style="padding:8px;border-bottom:1px solid ${MAIL.border};white-space:nowrap">${r.startDate.toLocaleString("es-MX", { dateStyle: "short", timeStyle: "short" })}</td>
 <td style="padding:8px;border-bottom:1px solid ${MAIL.border};white-space:nowrap">${r.endDate.toLocaleString("es-MX", { dateStyle: "short", timeStyle: "short" })}</td>
 <td style="padding:8px;border-bottom:1px solid ${MAIL.border};text-align:right">${r.totalSales}</td>
 <td style="padding:8px;border-bottom:1px solid ${MAIL.border};text-align:right">${money(r.totalAmount)}</td>
 <td style="padding:8px;border-bottom:1px solid ${MAIL.border};text-align:right">${money(r.totalTax || 0)}</td>
 <td style="padding:8px;border-bottom:1px solid ${MAIL.border};text-align:right">${money(r.openingAmount || 0)}</td>
 <td style="padding:8px;border-bottom:1px solid ${MAIL.border};text-align:right;color:${MAIL.warn}">${r.cashDelivered != null ? money(r.cashDelivered) : "—"}</td>
 <td style="padding:8px;border-bottom:1px solid ${MAIL.border};text-align:right;color:${MAIL.brand}">${r.cashLeft != null ? money(r.cashLeft) : "—"}</td>
 <td style="padding:8px;border-bottom:1px solid ${MAIL.border};text-align:right;font-weight:bold">${money(r.netAmount)}</td>
 <td style="padding:8px;border-bottom:1px solid ${MAIL.border};font-size:12px;color:${MAIL.muted}">${pms || "—"}</td>
 </tr>`;
 });

 return `<!DOCTYPE html><html><body style="font-family:Arial,sans-serif;color:${MAIL.ink}">
 <h2 style="margin:0 0 4px">💰 Cortes de turno</h2>
 <p style="color:${MAIL.muted};margin:0 0 16px">Del ${from.toLocaleDateString("es-MX")} al ${to.toLocaleDateString("es-MX")} · ${rows.length} turno(s)</p>
 <table style="border-collapse:collapse;width:100%;font-size:13px">
 <thead><tr style="background:${MAIL.ink};color:${MAIL.surface};text-align:left">
 <th style="padding:8px">Cajero</th><th style="padding:8px">Inicio</th><th style="padding:8px">Fin</th>
 <th style="padding:8px;text-align:right">Ventas</th><th style="padding:8px;text-align:right">Monto</th>
 <th style="padding:8px;text-align:right">Impuestos</th>
 <th style="padding:8px;text-align:right">Empezó</th><th style="padding:8px;text-align:right">Entregó</th>
 <th style="padding:8px;text-align:right">Dejó</th><th style="padding:8px;text-align:right">Neto</th>
 <th style="padding:8px">Pagos</th></tr></thead>
 <tbody>${body.join("")}</tbody></table>
 <p style="color:${MAIL.subtle};font-size:11px;margin-top:16px">Enviado automáticamente por Helios. Adjuntos: CSV (datos) y PNG (tabla).</p>
 </body></html>`;
}

export interface SendResult {
 ok: boolean;
 sent: number;
 error?: string;
}

// Envía el reporte del periodo [from,to]. Si cfg no se pasa, la lee de la BD.
export async function sendShiftReportEmail(
 from: Date,
 to: Date,
 cfgOverride?: EmailReportConfig
): Promise<SendResult> {
 const cfg = cfgOverride || (await getEmailReportConfig());
 if (!cfg.to || !cfg.smtpUser || !cfg.smtpPass) {
 return { ok: false, sent: 0, error: "Configuración de correo incompleta" };
 }

 const rows = await fetchShiftRows(from, to);
 if (rows.length === 0) {
 return { ok: true, sent: 0 }; // nada que reportar, no es error
 }

 const csv = buildCsv(rows);
 const png = await buildPng(rows);
 const html = buildHtml(rows, from, to);

 const transporter = await createTransporter(cfg);
 const dateStr = from.toISOString().slice(0, 10);
 const info = await transporter.sendMail({
 from: `"Helios" <${cfg.smtpUser}>`,
 to: cfg.to.split(",").map((s) => s.trim()).filter(Boolean),
 subject: `📊 Cortes de turno ${from.toLocaleDateString("es-MX")} – ${to.toLocaleDateString("es-MX")}`,
 html,
 attachments: [
 { filename: `cortes-turno-${dateStr}.csv`, content: csv, contentType: "text/csv" },
 ...(png ? [{ filename: `cortes-turno-${dateStr}.png`, content: png, contentType: "image/png" }] : []),
 ],
 });

 if (!cfgOverride) {
 await saveEmailReportConfig({ lastSent: new Date().toISOString() });
 }
 return { ok: true, sent: info.accepted?.length || 0 };
}
