// Ejecución de campañas (§8.2–8.6): segmento → destinatarios → envío con
// ventana horaria, tope diario, opt-in y bitácora. Nunca envía a un cliente
// sin marketingOptIn = true ni a números vacíos.
import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";
import { bridgeSend } from "@/lib/whatsapp/bridge";
import { getWhatsAppConfig } from "@/lib/whatsapp/config";

export interface Segment {
  kind?: string;
  productId?: number | null;
  departmentId?: number | null;
  inactiveDays?: number;
  discountPct?: number;
}

const DAY = 86_400_000;

function maskPhone(phone: string): string {
  const p = phone.replace(/[^\d]/g, "");
  if (p.length <= 4) return "••••";
  return `••••${p.slice(-4)}`;
}

/** Traduce el segmento a un filtro de Customer. Siempre exige opt-in y teléfono. */
export function segmentWhere(seg: Segment, now = new Date()): Record<string, unknown> {
  const where: Record<string, unknown> = {
    active: true,
    phone: { not: "" },
    marketingOptIn: true,
  };
  const kind = seg.kind || "inactivos";
  if (kind === "inactivos") {
    const days = Math.min(365, Math.max(7, Number(seg.inactiveDays) || 60));
    where.OR = [{ lastPurchaseAt: { lt: new Date(now.getTime() - days * DAY) } }, { lastPurchaseAt: null }];
  } else if (seg.productId) {
    where.sales = { some: { items: { some: { productId: Number(seg.productId) } } } };
  } else if (seg.departmentId) {
    where.sales = { some: { items: { some: { product: { departmentId: Number(seg.departmentId) } } } } };
  }
  return where;
}

export interface AudienceCounts {
  reachable: number;
  withPhone: number;
  withOptIn: number;
  excludedByOptIn: number;
}

/** «alcanzable: N · con teléfono: N · con opt-in: N» antes de guardar. */
export async function audienceCounts(seg: Segment, now = new Date()): Promise<AudienceCounts> {
  const days = Math.min(365, Math.max(7, Number(seg.inactiveDays) || 60));
  const base: Record<string, unknown> = { active: true };
  if ((seg.kind || "inactivos") === "inactivos") {
    base.OR = [{ lastPurchaseAt: { lt: new Date(now.getTime() - days * DAY) } }, { lastPurchaseAt: null }];
  } else if (seg.productId) {
    base.sales = { some: { items: { some: { productId: Number(seg.productId) } } } };
  } else if (seg.departmentId) {
    base.sales = { some: { items: { some: { product: { departmentId: Number(seg.departmentId) } } } } };
  }
  const [reachable, withPhone, withOptIn] = await Promise.all([
    prisma.customer.count({ where: base }),
    prisma.customer.count({ where: { ...base, phone: { not: "" } } }),
    prisma.customer.count({ where: { ...base, phone: { not: "" }, marketingOptIn: true } }),
  ]);
  return { reachable, withPhone, withOptIn, excludedByOptIn: withPhone - withOptIn };
}

export function renderTemplate(body: string, vars: { nombre?: string; negocio?: string; producto?: string; precio?: string; fecha?: string }): string {
  const map: Record<string, string> = {
    nombre: vars.nombre ?? "",
    negocio: vars.negocio ?? process.env.BUSINESS_NAME ?? "el negocio",
    producto: vars.producto ?? "",
    precio: vars.precio ?? "",
    fecha: vars.fecha ?? new Date().toLocaleDateString("es-MX"),
  };
  return body.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => map[k] ?? `{{${k}}}`);
}

/** Dentro de la ventana horaria local (sendFrom–sendTo, cruza medianoche). */
export function inSendWindow(sendFrom: string, sendTo: string, now = new Date()): boolean {
  const toMin = (s: string) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(s || "");
    return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
  };
  const cur = now.getHours() * 60 + now.getMinutes();
  const a = toMin(sendFrom || "09:00");
  const b = toMin(sendTo || "20:00");
  return a <= b ? cur >= a && cur <= b : cur >= a || cur <= b;
}

export async function setCampaignStatus(id: number, action: "launch" | "pause" | "resume" | "cancel" | "retry"): Promise<{ ok: boolean; error?: string; status?: string }> {
  const c = await prisma.campaign.findUnique({ where: { id } });
  if (!c) return { ok: false, error: "Campaña no encontrada" };

  if (action === "launch" || action === "resume") {
    if (action === "launch") {
      const seg = JSON.parse(c.segment || "{}") as Segment;
      const customers = await prisma.customer.findMany({ where: segmentWhere(seg) as Prisma.CustomerWhereInput, select: { id: true }, take: 5000 });
      if (customers.length === 0) return { ok: false, error: "El segmento no tiene clientes con teléfono y consentimiento" };
      // SQLite no soporta skipDuplicates: se filtran los que ya son destinatarios.
      const already = await prisma.campaignRecipient.findMany({ where: { campaignId: c.id }, select: { customerId: true } });
      const have = new Set(already.map((a) => a.customerId));
      const fresh = customers.filter((cu) => !have.has(cu.id));
      if (fresh.length > 0) {
      await prisma.campaignRecipient.createMany({
      data: fresh.map((cu) => ({ campaignId: c.id, customerId: cu.id, status: "pending" })),
      });
      }
    }
    await prisma.campaign.update({ where: { id }, data: { status: "running", startedAt: c.startedAt ?? new Date() } });
    return { ok: true, status: "running" };
  }
  if (action === "pause") {
    await prisma.campaign.update({ where: { id }, data: { status: "paused" } });
    return { ok: true, status: "paused" };
  }
  if (action === "cancel") {
    await prisma.campaign.update({ where: { id }, data: { status: "cancelled", finishedAt: new Date() } });
    return { ok: true, status: "cancelled" };
  }
  // retry: solo los fallidos vuelven a pendiente (no reenvía enviados)
  await prisma.campaignRecipient.updateMany({ where: { campaignId: id, status: "failed" }, data: { status: "pending", error: "" } });
  return { ok: true, status: c.status };
}

/** Procesa las campañas en curso; se llama desde el bucle cada 30 s. */
export async function processCampaigns(now = new Date()): Promise<{ sent: number; campaigns: number }> {
  const running = await prisma.campaign.findMany({ where: { status: "running" }, take: 20 });
  let sent = 0;
  for (const c of running) {
    if (!inSendWindow(c.sendFrom, c.sendTo, now)) continue;

    const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const sentToday = await prisma.campaignRecipient.count({ where: { campaignId: c.id, status: "sent", sentAt: { gte: dayStart } } });
    let quota = Math.min(Math.max(0, c.dailyCap - sentToday), 25); // lote máximo por ciclo
    if (quota <= 0) continue;

    const pending = await prisma.campaignRecipient.findMany({
      where: { campaignId: c.id, status: "pending" },
      orderBy: { id: "asc" },
      take: quota,
      include: { /* nada extra */ },
    });
    if (pending.length === 0) {
      const left = await prisma.campaignRecipient.count({ where: { campaignId: c.id, status: { in: ["pending", "failed"] } } });
      if (left === 0) await prisma.campaign.update({ where: { id: c.id }, data: { status: "done", finishedAt: now } });
      continue;
    }

    const cfg = await getWhatsAppConfig();
    for (const r of pending) {
      const customer = await prisma.customer.findUnique({ where: { id: r.customerId }, select: { name: true, phone: true, marketingOptIn: true } });
      if (!customer || !customer.phone || !customer.marketingOptIn) {
        await prisma.campaignRecipient.update({ where: { id: r.id }, data: { status: "opted_out", error: "Sin consentimiento" } });
        continue;
      }
      const text = renderTemplate(c.body, { nombre: customer.name.split(" ")[0] || "hola" });

      let ok = false;
      let error = "";
      if (!cfg.enabled) {
        error = "Canal WhatsApp desactivado";
      } else {
        const res = await bridgeSend(customer.phone, text);
        ok = res.ok;
        error = res.error || "";
      }

      const log = await prisma.messageLog.create({
        data: { channel: c.channel === "email" ? "email" : "whatsapp", direction: "out", phoneMasked: maskPhone(customer.phone), text: text.slice(0, 500), campaignId: c.id, result: ok ? "ok" : "error" },
      });
      await prisma.campaignRecipient.update({
        where: { id: r.id },
        data: { status: ok ? "sent" : "failed", sentAt: ok ? now : null, messageId: log.id, error: ok ? "" : error.slice(0, 200) },
      });
      if (ok) sent++;
      quota--;
      if (quota <= 0) break;
      if (!cfg.enabled || (!ok && /no conectado|token|puente/i.test(error))) break; // sin puente: se reintenta al siguiente ciclo
    }
  }
  return { sent, campaigns: running.length };
}

const g = globalThis as unknown as { __posCampaignLoop?: { started: boolean; running: boolean } };
export function startCampaignLoop(): void {
  const s = (g.__posCampaignLoop ??= { started: false, running: false });
  if (s.started) return;
  s.started = true;
  setInterval(async () => {
    if (s.running) return;
    s.running = true;
    try {
      await processCampaigns();
    } catch (e) {
      console.error("[campaigns] error:", e instanceof Error ? e.message : e);
    } finally {
      s.running = false;
    }
  }, 30_000);
  console.log("[campaigns] bucle de envío iniciado (cada 30 s)");
}
