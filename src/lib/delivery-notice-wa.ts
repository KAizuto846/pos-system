// Avisos de llegada (§7.3): cuando un producto que un cliente pidió en su
// lista (wishlist) llega al negocio:
//  - Si la llegada viene de un pedido recibido (orderId existe): se avisa al
//    cliente por WhatsApp, con la imagen del producto adjunta si existe.
//  - Si la llegada NO viene de un pedido (stock directo): se crea un aviso
//    para el cajero (DeliveryNotice con orderId = null) en el banner.
import fs from "node:fs";
import { prisma } from "@/lib/db";
import { bridgeSend } from "@/lib/whatsapp/bridge";
import { getWhatsAppConfig } from "@/lib/whatsapp/config";
import { productImageExists, productImageFile } from "@/lib/product-images";

function mask(phone: string): string {
 const p = phone.replace(/[^\d]/g, "");
 return p.length <= 4 ? "••••" : `••••${p.slice(-4)}`;
}

function mimeOf(buf: Buffer): string {
 if (buf.length > 8 && buf[0] === 0x89) return "image/png";
 if (buf.length > 3 && buf[0] === 0xff) return "image/jpeg";
 return "image/webp";
}

/** Imagen del producto pedido por el cliente (la primera de su wishlist que tenga foto). */
async function wishlistImageFor(customerId: number): Promise<{ base64: string; mime: string } | undefined> {
 try {
 const items = await prisma.customerWishlistItem.findMany({
 where: { customerId, productId: { not: null } },
 orderBy: { createdAt: "desc" },
 take: 8,
 select: { productId: true },
 });
 for (const it of items) {
 if (it.productId && productImageExists(it.productId)) {
 const buf = fs.readFileSync(productImageFile(it.productId));
 if (buf.length > 0) return { base64: buf.toString("base64"), mime: mimeOf(buf) };
 }
 }
 } catch {
 /* sin imagen: se envía solo texto */
 }
 return undefined;
}

function noticeText(customerName: string, items: Array<{ name?: string; quantity?: number }>): string {
 const names = items.map((i) => `${i.name ?? "producto"}${i.quantity ? ` ×${i.quantity}` : ""}`).join(", ");
 const business = process.env.BUSINESS_NAME || "el negocio";
 return `Hola ${(customerName || "").split(" ")[0] || "cliente"}, tu producto ${names || "solicitado"} ya llegó a ${business}. Te lo apartamos 48 h.`;
}

/** Reenvía (o envía por primera vez) el aviso de una sola notificación. */
export async function notifyDeliveryNoticeById(id: number): Promise<{ ok: boolean; error?: string }> {
 try {
 const cfg = await getWhatsAppConfig();
 if (!cfg.enabled) return { ok: false, error: "El canal de WhatsApp está desactivado" };
 const n = await prisma.deliveryNotice.findUnique({
 where: { id },
 select: { id: true, items: true, customer: { select: { id: true, name: true, phone: true } } },
 });
 if (!n) return { ok: false, error: "Aviso no encontrado" };
 const phone = (n.customer?.phone || "").replace(/[^\d]/g, "");
 if (!phone) return { ok: false, error: "El cliente no tiene teléfono registrado" };

 let items: Array<{ name?: string; quantity?: number }> = [];
 try {
 items = JSON.parse(n.items || "[]") as Array<{ name?: string; quantity?: number }>;
 } catch {
 items = [];
 }
 const text = noticeText(n.customer?.name || "", items);
 const media = n.customer?.id ? await wishlistImageFor(n.customer.id) : undefined;
 const res = await bridgeSend(phone, text, media);
 await prisma.messageLog.create({
 data: { channel: "whatsapp", direction: "out", phoneMasked: mask(phone), text: (media ? "[imagen] " : "") + text.slice(0, 480), result: res.ok ? "ok" : "error" },
 });
 if (!res.ok) return { ok: false, error: res.error || "No se pudo enviar (¿WhatsApp conectado?)" };
 await prisma.deliveryNotice.update({ where: { id }, data: { channel: "whatsapp", sentAt: new Date() } });
 return { ok: true };
 } catch (e) {
 return { ok: false, error: e instanceof Error ? e.message : "Error al reenviar el aviso" };
 }
}

export async function notifyDeliveryNotices(orderId: number): Promise<{ sent: number; skipped: number }> {
 let sent = 0;
 let skipped = 0;
 try {
 const cfg = await getWhatsAppConfig();
 const notices = await prisma.deliveryNotice.findMany({
 where: { orderId, status: "pending" },
 select: { id: true, items: true, customerId: true, customer: { select: { id: true, name: true, phone: true } } },
 });
 for (const n of notices) {
 const phone = (n.customer?.phone || "").replace(/[^\d]/g, "");
 if (!cfg.enabled || !phone) {
 skipped++;
 continue;
 }
 let items: Array<{ name?: string; quantity?: number }> = [];
 try {
 items = JSON.parse(n.items || "[]") as Array<{ name?: string; quantity?: number }>;
 } catch {
 items = [];
 }
 const text = noticeText(n.customer.name || "", items);
 const media = await wishlistImageFor(n.customerId);
 const res = await bridgeSend(phone, text, media);
 await prisma.messageLog.create({
 data: { channel: "whatsapp", direction: "out", phoneMasked: mask(phone), text: (media ? "[imagen] " : "") + text.slice(0, 480), result: res.ok ? "ok" : "error" },
 });
 if (res.ok) {
 await prisma.deliveryNotice.update({ where: { id: n.id }, data: { channel: "whatsapp", sentAt: new Date() } });
 sent++;
 } else {
 skipped++;
 }
 }
 } catch (e) {
 console.error("[notice-wa] error:", e instanceof Error ? e.message : e);
 }
 return { sent, skipped };
}

/**
 * Llegada directa de stock (sin pedido recibido): si algún cliente tiene el
 * producto en su lista, crea/actualiza un aviso para el cajero (banner) con
 * orderId = null. No envía WhatsApp: eso corresponde cuando hay pedido.
 */
export async function notifyWishlistArrivalsWithoutOrder(productId: number): Promise<{ notices: number }> {
 try {
 const since = new Date(Date.now() - 90 * 86_400_000);
 const product = await prisma.product.findUnique({ where: { id: productId }, select: { id: true, name: true, stock: true, active: true } });
 if (!product || !product.active || product.stock <= 0) return { notices: 0 };
 const wishlist = await prisma.customerWishlistItem.findMany({
 where: { productId, createdAt: { gte: since } },
 select: { customerId: true, quantity: true, customer: { select: { active: true } } },
 });
 let created = 0;
 for (const w of wishlist) {
 if (!w.customer?.active) continue;
 const existing = await prisma.deliveryNotice.findFirst({
 where: { orderId: null, customerId: w.customerId, status: "pending" },
 });
 const items = [{ name: product.name, quantity: w.quantity || 1 }];
 if (existing) {
 let prev: Array<{ name?: string; quantity?: number }> = [];
 try { prev = JSON.parse(existing.items || "[]"); } catch { prev = []; }
 if (!prev.some((p) => p.name === product.name)) {
 prev.push(items[0]);
 await prisma.deliveryNotice.update({ where: { id: existing.id }, data: { items: JSON.stringify(prev) } });
 }
 continue;
 }
 await prisma.deliveryNotice.create({
 data: { orderId: null, customerId: w.customerId, items: JSON.stringify(items), status: "pending" },
 });
 created++;
 }
 return { notices: created };
 } catch (e) {
 console.error("[notice-wa] llegada directa:", e instanceof Error ? e.message : e);
 return { notices: 0 };
 }
}
