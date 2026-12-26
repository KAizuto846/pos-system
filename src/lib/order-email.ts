// Envío por correo de cada nota de pedido (registro automático).
// Reutiliza el SMTP configurado para los reportes de turnos (email_report.*)
// y solo agrega un destino propio: order_email.to en AppSetting.
// Genera: tabla HTML en el cuerpo + CSV (Excel) + PNG (sharp, sin navegador).

import { PRINT } from "@/lib/palette";
import { prisma } from "@/lib/db";
import * as fs from "node:fs";
import * as path from "node:path";
import { svgToPng } from "@/lib/optional-sharp";
import nodemailer from "nodemailer";
import { getEmailReportConfig, createTransporter } from "./email-reports";

const ORDER_EMAIL_TO = "order_email.to";

export async function getOrderEmailTo(): Promise<string> {
 const row = await prisma.appSetting.findUnique({ where: { key: ORDER_EMAIL_TO } });
 return row?.value || "";
}

export async function saveOrderEmailTo(to: string): Promise<void> {
 await prisma.appSetting.upsert({
 where: { key: ORDER_EMAIL_TO },
 create: { key: ORDER_EMAIL_TO, value: to },
 update: { value: to },
 });
}

export interface OrderEmailItem {
 productName: string;
 productBarcode: string | null;
 quantity: number;
 isBox: boolean | null;
 unitsPerBox: number | null;
 costPrice: number | null;
}

export interface OrderEmailData {
 orderId: number;
 supplierName: string;
 createdAt: Date;
 createdBy?: string | null;
 notes?: string | null;
 items: OrderEmailItem[];
}

const money = (n: number) =>
 "$" + (n || 0).toLocaleString("es-MX", { minimumFractionDigits: 2 });

const esc = (s: string) =>
 String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function buildCsv(order: OrderEmailData): string {
 const header = "Producto,Codigo,Cantidad,Presentacion,Costo proveedor,Subtotal";
 const lines: string[] = [header];
 for (const it of order.items) {
 const pres = it.isBox ? `Caja (${it.unitsPerBox ?? "?"} pzas)` : "Pza";
 const subtotal = (it.costPrice || 0) * (it.quantity || 0);
 lines.push(
 [
 `"${it.productName.replace(/"/g, '""')}"`,
 it.productBarcode || "",
 String(it.quantity),
 pres,
 money(it.costPrice || 0),
 money(subtotal),
 ].join(",")
 );
 }
 const total = order.items.reduce((s, i) => s + (i.costPrice || 0) * (i.quantity || 0), 0);
 lines.push("");
 lines.push(`TOTAL,,,,,${money(total)}`);
 // BOM para que Excel respete acentos
 return "\ufeff" + lines.join("\r\n");
}

function buildHtml(order: OrderEmailData): string {
 const rows = order.items
 .map((it) => {
 const pres = it.isBox ? `Caja (${it.unitsPerBox ?? "?"} pzas)` : "Pza";
 const subtotal = (it.costPrice || 0) * (it.quantity || 0);
 return `<tr>
 <td style="padding:6px 10px;border-bottom:1px solid ${PRINT.line}">${esc(it.productName)}</td>
 <td style="padding:6px 10px;border-bottom:1px solid ${PRINT.line}">${esc(it.productBarcode || "—")}</td>
 <td style="padding:6px 10px;border-bottom:1px solid ${PRINT.line};text-align:center">${it.quantity}</td>
 <td style="padding:6px 10px;border-bottom:1px solid ${PRINT.line}">${pres}</td>
 <td style="padding:6px 10px;border-bottom:1px solid ${PRINT.line};text-align:right">${money(it.costPrice || 0)}</td>
 <td style="padding:6px 10px;border-bottom:1px solid ${PRINT.line};text-align:right">${money(subtotal)}</td>
 </tr>`;
 })
 .join("");
 const total = order.items.reduce((s, i) => s + (i.costPrice || 0) * (i.quantity || 0), 0);
 const fecha = order.createdAt.toLocaleString("es-MX");
 return `<div style="font-family:Arial,sans-serif;max-width:720px">
 <h2 style="margin:0 0 4px">Nota de pedido #${order.orderId}</h2>
 <p style="margin:0 0 12px;color:${PRINT.soft}">${esc(order.supplierName)} · ${fecha}${order.createdBy ? ` · Creado por ${esc(order.createdBy)}` : ""}</p>
 ${order.notes ? `<p style="margin:0 0 12px"><em>Notas: ${esc(order.notes)}</em></p>` : ""}
 <table style="border-collapse:collapse;width:100%;font-size:13px">
 <thead><tr style="background:${PRINT.ink};color:${PRINT.paper}">
 <th style="padding:8px 10px;text-align:left">Producto</th>
 <th style="padding:8px 10px;text-align:left">Código</th>
 <th style="padding:8px 10px">Cant.</th>
 <th style="padding:8px 10px;text-align:left">Presentación</th>
 <th style="padding:8px 10px;text-align:right">Costo</th>
 <th style="padding:8px 10px;text-align:right">Subtotal</th>
 </tr></thead>
 <tbody>${rows}</tbody>
 <tfoot><tr>
 <td colspan="5" style="padding:8px 10px;text-align:right;font-weight:bold">TOTAL</td>
 <td style="padding:8px 10px;text-align:right;font-weight:bold">${money(total)}</td>
 </tr></tfoot>
 </table>
 <p style="color:${PRINT.muted};font-size:11px;margin-top:12px">Correo automático del Helios — registro de pedidos.</p>
 </div>`;
}

async function buildPng(order: OrderEmailData): Promise<Buffer | null> {
 const colX = [20, 380, 620, 700, 850, 1040];
 const W = 1180;
 const rowH = 30;
 const headH = 40;
 const titleH = 64;
 const H = titleH + headH + order.items.length * rowH + 60;

 let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="Arial, sans-serif">
 <rect width="${W}" height="${H}" fill="${PRINT.paper}"/>
 <text x="24" y="34" font-size="19" font-weight="bold" fill="${PRINT.ink}">Nota de pedido #${order.orderId} — ${esc(order.supplierName)}</text>
 <text x="24" y="54" font-size="12" fill="${PRINT.soft}">${esc(order.createdAt.toLocaleString("es-MX"))}${order.createdBy ? ` · Creado por ${esc(order.createdBy)}` : ""}</text>
 <rect x="0" y="${titleH}" width="${W}" height="${headH}" fill="${PRINT.ink}"/>`;

 const heads = ["Producto", "Código", "Cant.", "Presentación", "Costo", "Subtotal"];
 heads.forEach((h, i) => {
 const anchor = i >= 2 && i <= 5 && i !== 3 ? "middle" : i === 5 ? "end" : "start";
 svg += `<text x="${colX[i]}" y="${titleH + 25}" font-size="12" font-weight="bold" fill="${PRINT.paper}" text-anchor="${anchor}">${esc(h)}</text>`;
 });

 let y = titleH + headH;
 order.items.forEach((it, idx) => {
 const bg = idx % 2 === 0 ? "${PRINT.altRow}" : "${PRINT.paper}";
 svg += `<rect x="0" y="${y}" width="${W}" height="${rowH}" fill="${bg}"/>`;
 const subtotal = (it.costPrice || 0) * (it.quantity || 0);
 const pres = it.isBox ? `Caja (${it.unitsPerBox ?? "?"} pzas)` : "Pza";
 const cells = [
 { x: colX[0], v: it.productName, a: "start" },
 { x: colX[1], v: it.productBarcode || "—", a: "start" },
 { x: colX[2], v: String(it.quantity), a: "middle" },
 { x: colX[3], v: pres, a: "start" },
 { x: colX[4], v: money(it.costPrice || 0), a: "end" },
 { x: colX[5], v: money(subtotal), a: "end" },
 ];
 for (const c of cells) {
 svg += `<text x="${c.x}" y="${y + 19}" font-size="11.5" fill="${PRINT.ink}" text-anchor="${c.a}">${esc(c.v)}</text>`;
 }
 y += rowH;
 });

 const total = order.items.reduce((s, i) => s + (i.costPrice || 0) * (i.quantity || 0), 0);
 svg += `<rect x="0" y="${y}" width="${W}" height="34" fill="${PRINT.ink}"/>
 <text x="${colX[5]}" y="${y + 22}" font-size="13" font-weight="bold" fill="${PRINT.paper}" text-anchor="end">TOTAL ${money(total)}</text>
 </svg>`;

 return svgToPng(svg);
}

// Envía el correo de registro del pedido. Devuelve el resultado (no lanza).
export async function sendOrderEmail(order: OrderEmailData): Promise<{ ok: boolean; error?: string }> {
 try {
 const to = await getOrderEmailTo();
 if (!to) return { ok: false, error: "Sin correo destino de pedidos configurado" };

 const cfg = await getEmailReportConfig();
 if (!cfg.smtpUser || !cfg.smtpPass) {
 return { ok: false, error: "SMTP no configurado (configúralo en Reportes por correo)" };
 }

 const csv = buildCsv(order);
 const png = await buildPng(order);
 const html = buildHtml(order);
 const stamp = order.createdAt.toISOString().slice(0, 16).replace(/[:T]/g, "-");

 const transporter = await createTransporter(cfg);
 const info = await transporter.sendMail({
 from: `"Helios" <${cfg.smtpUser}>`,
 to: to.split(",").map((s) => s.trim()).filter(Boolean),
 subject: `🧾 Pedido #${order.orderId} — ${order.supplierName} (${order.items.length} productos)`,
 html,
 attachments: [
 { filename: `pedido-${order.orderId}-${stamp}.csv`, content: csv, contentType: "text/csv" },
 // El PNG es opcional: si sharp no carga en el equipo, el correo
 // sale igual con HTML + CSV.
 ...(png ? [{ filename: `pedido-${order.orderId}-${stamp}.png`, content: png, contentType: "image/png" }] : []),
 ],
 });

 return { ok: true };
 } catch (e) {
 const error = e instanceof Error ? e.message : "Error desconocido al enviar correo de pedido";
 console.error("[order-email]", error);
 return { ok: false, error };
 }
}
