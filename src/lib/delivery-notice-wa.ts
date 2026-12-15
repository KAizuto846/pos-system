// Aviso de llegada por WhatsApp (§7.3): cuando llega un pedido y existe un
// DeliveryNotice para un cliente con teléfono, se le avisa. No requiere
// opt-in de marketing: el cliente pidió el producto (interés propio).
import { prisma } from "@/lib/db";
import { bridgeSend } from "@/lib/whatsapp/bridge";
import { getWhatsAppConfig } from "@/lib/whatsapp/config";

function mask(phone: string): string {
  const p = phone.replace(/[^\d]/g, "");
  return p.length <= 4 ? "••••" : `••••${p.slice(-4)}`;
}

/** Reenvía (o envía por primera vez) el aviso de una sola notificación. */
export async function notifyDeliveryNoticeById(id: number): Promise<{ ok: boolean; error?: string }> {
  try {
    const cfg = await getWhatsAppConfig();
    if (!cfg.enabled) return { ok: false, error: "El canal de WhatsApp está desactivado" };
    const n = await prisma.deliveryNotice.findUnique({
      where: { id },
      select: { id: true, items: true, customer: { select: { name: true, phone: true } } },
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
    const names = items.map((i) => `${i.name ?? "producto"}${i.quantity ? ` ×${i.quantity}` : ""}`).join(", ");
    const business = process.env.BUSINESS_NAME || "el negocio";
    const text = `Hola ${(n.customer.name || "").split(" ")[0] || "cliente"}, tu producto ${names || "solicitado"} ya llegó a ${business}. Te lo apartamos 48 h.`;
    const res = await bridgeSend(phone, text);
    await prisma.messageLog.create({
      data: { channel: "whatsapp", direction: "out", phoneMasked: mask(phone), text: text.slice(0, 500), result: res.ok ? "ok" : "error" },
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
      select: { id: true, items: true, customerId: true, customer: { select: { name: true, phone: true } } },
    });
    for (const n of notices) {
      const phone = (n.customer?.phone || "").replace(/[^\d]/g, "");
      if (!cfg.enabled || !phone || n.customer?.phone === undefined) {
        skipped++;
        continue;
      }
      let items: Array<{ name?: string; quantity?: number }> = [];
      try {
        items = JSON.parse(n.items || "[]") as Array<{ name?: string; quantity?: number }>;
      } catch {
        items = [];
      }
      const names = items.map((i) => `${i.name ?? "producto"}${i.quantity ? ` ×${i.quantity}` : ""}`).join(", ");
      const business = process.env.BUSINESS_NAME || "el negocio";
      const text = `Hola ${(n.customer.name || "").split(" ")[0] || "cliente"}, tu producto ${names || "solicitado"} ya llegó a ${business}. Te lo apartamos 48 h.`;
      const res = await bridgeSend(phone, text);
      await prisma.messageLog.create({
        data: { channel: "whatsapp", direction: "out", phoneMasked: mask(phone), text: text.slice(0, 500), result: res.ok ? "ok" : "error" },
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
