// Mensajes entrantes de WhatsApp (§5.3): allowlist, comandos sin IA, rate
// limit y (si está activo) respuesta con el agente. Nunca lanza hacia el
// llamador: un fallo aquí no debe tumbar el POS.
import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import { bridgeIncoming, bridgeSend } from "@/lib/whatsapp/bridge";
import { getWhatsAppConfig, parsePhones } from "@/lib/whatsapp/config";
import { getAiConfig } from "@/lib/agent/config";
import { runAgent } from "@/lib/agent/loop";
import { normalizeRole, type ToolContext } from "@/lib/agent/permissions";
import { looksLikeStockQuestion, normalizeText, queryFromQuestion, searchCatalog } from "@/lib/whatsapp/catalog";

const CURSOR_KEY = "whatsapp.cursor";

// ---- Utilidades puras (con pruebas) ----------------------------------------

export function isAllowedPhone(phone: string, allowedCsv: string): boolean {
  const clean = phone.replace(/[^\d]/g, "");
  if (!clean) return false;
  const list = parsePhones(allowedCsv);
  return list.some((p) => p === clean || p.endsWith(clean) || clean.endsWith(p));
}

export type WaCommand =
  | { cmd: "ayuda" }
  | { cmd: "producto"; arg: string }
  | { cmd: "stock" }
  | { cmd: "reporte"; range: string };

/** Comandos rápidos que NO pasan por el modelo (§5.3). */
export function parseCommand(text: string): WaCommand | null {
  const t = text.trim();
  if (!t.startsWith("/")) return null;
  const [head, ...rest] = t.toLowerCase().split(/\s+/);
  const arg = rest.join(" ").trim();
  if (head === "/ayuda" || head === "/help") return { cmd: "ayuda" };
  if (head === "/stock") return { cmd: "stock" };
  if (head === "/p" || head === "/producto") return { cmd: "producto", arg };
  if (head === "/reporte" || head === "/report") {
    const range = ["hoy", "ayer", "semana", "mes"].includes(arg) ? arg : "hoy";
    return { cmd: "reporte", range };
  }
  return null;
}

/** Límite por número (20/h) y global (300/día). Ventana deslizante. */
export class RateLimiter {
  private perPhone = new Map<string, number[]>();
  private global: number[] = [];
  constructor(private perHour = 20, private perDay = 300) {}

  check(phone: string, now = Date.now()): { ok: boolean; reason?: string } {
    const hourAgo = now - 3600_000;
    const dayAgo = now - 86_400_000;
    const recent = (this.perPhone.get(phone) ?? []).filter((t) => t > hourAgo);
    this.perPhone.set(phone, recent);
    this.global = this.global.filter((t) => t > dayAgo);
    if (recent.length >= this.perHour) return { ok: false, reason: "rate-limit-hora" };
    if (this.global.length >= this.perDay) return { ok: false, reason: "rate-limit-dia" };
    recent.push(now);
    this.global.push(now);
    return { ok: true };
  }
}

const g = globalThis as unknown as { __posWaInbound?: { limiter: RateLimiter; running: boolean; cursor: number; started: boolean } };
function state() {
  if (!g.__posWaInbound) g.__posWaInbound = { limiter: new RateLimiter(), running: false, cursor: -1, started: false };
  return g.__posWaInbound;
}

function phoneHash(phone: string): string {
  return createHash("sha256").update(phone).digest("hex").slice(0, 16);
}

// ---- Comandos --------------------------------------------------------------

async function runCommand(cmd: WaCommand, ctx: ToolContext): Promise<string> {
  if (cmd.cmd === "ayuda") {
    return [
      "Comandos rápidos:",
      "/producto CODIGO — busca un producto por código de barras",
      "/stock — productos bajo mínimo",
      "/reporte hoy|ayer|semana|mes — ventas del periodo",
      "Cualquier otra pregunta la contesto con datos del POS.",
    ].join("\n");
  }
  if (cmd.cmd === "producto") {
    if (!cmd.arg) return "Uso: /producto 7501234567890";
    const p = await prisma.product.findFirst({
      where: { OR: [{ barcode: cmd.arg }, { name: { contains: cmd.arg } }] },
      select: { name: true, barcode: true, price: true, stock: true, minStock: true, active: true },
    });
    if (!p) return `No encontré «${cmd.arg}».`;
    return `${p.name}\nCódigo: ${p.barcode}\nPrecio: $${p.price.toFixed(2)}\nStock: ${p.stock} (mínimo ${p.minStock})${p.active ? "" : "\n⚠️ Retirado"}`;
  }
  if (cmd.cmd === "stock") {
    const low = await prisma.product.findMany({
      where: { active: true, stock: { lte: prisma.product.fields.minStock } },
      select: { name: true, stock: true, minStock: true },
      orderBy: { stock: "asc" },
      take: 8,
    });
    if (low.length === 0) return "Nada está bajo mínimo.";
    return `Bajo mínimo (${low.length}):\n` + low.map((p) => `• ${p.name}: ${p.stock}/${p.minStock}`).join("\n");
  }
  // reporte
  const { resolveRange } = await import("@/lib/agent/tools");
  const { from, to } = resolveRange(cmd.range, undefined);
  const scope = ctx.role === "ADMIN" ? {} : { userId: ctx.userId };
  const [agg, count] = await Promise.all([
    prisma.sale.aggregate({ where: { ...scope, createdAt: { gte: from, lte: to } }, _sum: { total: true } }),
    prisma.sale.count({ where: { ...scope, createdAt: { gte: from, lte: to } } }),
  ]);
  const total = agg._sum.total ?? 0;
  return `Ventas ${cmd.range}${ctx.role === "ADMIN" ? "" : " (tuyas)"}: $${total.toFixed(2)} en ${count} ticket(s).`;
}

// ---- Clientes (§7.4) -------------------------------------------------------

const gCust = globalThis as unknown as { __posWaOffers?: Map<number, { productId: number; name: string; at: number }> };
function offers(): Map<number, { productId: number; name: string; at: number }> {
  if (!gCust.__posWaOffers) gCust.__posWaOffers = new Map();
  return gCust.__posWaOffers;
}

export async function findCustomerByPhone(phone: string): Promise<{ id: number; name: string; whatsappVerifiedAt: Date | null } | null> {
  const clean = phone.replace(/[^\d]/g, "");
  const last10 = clean.slice(-10);
  if (last10.length < 10) return null;
  return prisma.customer.findFirst({
    where: { active: true, phone: { contains: last10 } },
    select: { id: true, name: true, whatsappVerifiedAt: true },
  });
}

/** Respuesta a un cliente registrado que escribe al número del negocio. */
async function handleCustomerMessage(
  customer: { id: number; name: string; whatsappVerifiedAt: Date | null },
  raw: { from: string; text: string },
  cfg: Awaited<ReturnType<typeof getWhatsAppConfig>>
): Promise<IncomingResult> {
  const markVerified = async () => {
    if (!customer.whatsappVerifiedAt) {
      await prisma.customer.update({ where: { id: customer.id }, data: { whatsappVerifiedAt: new Date() } }).catch(() => undefined);
    }
  };

  // ¿Aceptó la oferta de aviso de llegada?
  const offer = offers().get(customer.id);
  if (offer && /^(si|sí|sip|claro|va|de una|por favor|yes)$/i.test(normalizeText(raw.text))) {
    offers().delete(customer.id);
    await prisma.customerWishlistItem.create({ data: { customerId: customer.id, productId: offer.productId, name: offer.name, quantity: 1, notes: "vía WhatsApp" } });
    await markVerified();
    return { reply: `Listo, ${customer.name.split(" ")[0]}: te avisamos en este mismo número cuando llegue ${offer.name}.` };
  }
  if (offer && Date.now() - offer.at > 24 * 3600_000) offers().delete(customer.id);

  const query = queryFromQuestion(raw.text);
  if (query && (looksLikeStockQuestion(raw.text) || query.length >= 3)) {
    const items = await prisma.product.findMany({
      where: { active: true },
      select: { id: true, name: true, price: true, stock: true, minStock: true, active: true },
      take: 800,
    });
    const found = searchCatalog(query, items, 3);
    await markVerified();
    if (found.length === 0) {
      return { reply: `No encontré «${query}» en el catálogo. ¿Me lo escribes como aparece en el empaque o con otra palabra?` };
    }
    const { item } = found[0];
    if (item.stock > 0) {
      const detail = cfg.stockDetail ? ` (${item.stock} disponibles)` : "";
      return { reply: `Sí hay: ${item.name} — $${item.price.toFixed(2)}${detail}.` };
    }
    offers().set(customer.id, { productId: item.id, name: item.name, at: Date.now() });
    return { reply: `Por ahora no hay existencias de ${item.name}. ¿Te aviso cuando llegue? Responde SÍ y lo apuntamos.` };
  }

  // Pregunta libre: agente restringido (solo catálogo) si está activo.
  if (!cfg.autoReply) return { reply: null, reason: "autoReply-desactivado" };
  const ai = await getAiConfig();
  if (!ai.enabled || !ai.baseUrl || !ai.apiKey || !ai.model) {
    return { reply: "Puedo consultarte existencias del catálogo: escribe el producto que buscas." };
  }
  const ctx: ToolContext = { userId: 0, userName: customer.name.split(" ")[0] || "cliente", role: "CUSTOMER" };
  const result = await runAgent({
    cfg: ai,
    ctx,
    businessName: process.env.BUSINESS_NAME || "el negocio",
    history: [],
    message: raw.text,
  });
  await markVerified();
  return { reply: result.reply.slice(0, 3500) };
}

// ---- Proveedores ---------------------------------------------------------

export async function findSupplierByPhone(phone: string) {
 const clean = phone.replace(/[^\d]/g, "");
 const last10 = clean.slice(-10);
 if (last10.length < 10) return null;
 const candidate = await prisma.supplier.findFirst({
 where: { phone: { contains: last10 } },
 select: { id: true, name: true, contact: true, phone: true },
 });
 if (!candidate) return null;
 const candDigits = candidate.phone.replace(/[^\d]/g, "");
 return candDigits.slice(-10) === last10 ? candidate : null;
}

/** Respuesta a un proveedor identificado por su teléfono registrado. */
async function handleSupplierMessage(
 supplier: { id: number; name: string; contact: string; phone: string },
 raw: { from: string; text: string },
 cfg: Awaited<ReturnType<typeof getWhatsAppConfig>>
): Promise<IncomingResult> {
 const greeting = supplier.contact || supplier.name;
 const text = normalizeText(raw.text);
 if (/pedido|entrega|estado/.test(text)) {
 const orders = await prisma.supplierOrder.findMany({
 where: { supplierId: supplier.id },
 orderBy: { createdAt: "desc" },
 take: 3,
 select: { id: true, status: true, createdAt: true },
 });
 if (orders.length === 0) return { reply: `Hola ${greeting}, no tenemos pedidos registrados con ${supplier.name}.` };
 const labels: Record<string, string> = { pending: "pendiente", on_hold: "en espera", ready: "listo", sent: "enviado", received: "recibido", cancelled: "cancelado" };
 return { reply: `Hola ${greeting}, tus últimos pedidos:\n` + orders.map((o) => `• #${o.id} · ${labels[o.status] || o.status}`).join("\n") };
 }
 if (cfg.autoReply) {
 const ai = await getAiConfig();
 if (ai.enabled && ai.baseUrl && ai.apiKey && ai.model) {
 // Contexto restringido (catálogo) para no exponer datos internos a terceros.
 const ctx: ToolContext = { userId: 0, userName: greeting, role: "CUSTOMER" };
 const result = await runAgent({ cfg: ai, ctx, businessName: process.env.BUSINESS_NAME || "el negocio", history: [], message: raw.text });
 return { reply: result.reply.slice(0, 3500) };
 }
 }
 return { reply: `Hola ${greeting}, recibimos tu mensaje para ${supplier.name}. Un encargado te responderá pronto.` };
}

// ---- Procesar un mensaje ---------------------------------------------------

export interface IncomingResult {
  reply: string | null;
  reason?: string;
}

export async function handleIncoming(raw: { from: string; text: string; pushName?: string }): Promise<IncomingResult> {
  try {
    const cfg = await getWhatsAppConfig();
    if (!cfg.enabled) return { reply: null, reason: "canal-desactivado" };

    const from = raw.from.replace(/[^\d]/g, "");
    const rl = state().limiter.check(from);
    if (!rl.ok) return { reply: null, reason: rl.reason };

    // Baja de promociones (§7.2): STOP / «no gracias» desde el propio número.
    if (/^(stop|baja|salir|no gracias|no, gracias)$/i.test(raw.text.trim())) {
    const last10 = from.slice(-10);
    const custStop = await prisma.customer.findFirst({ where: { phone: { contains: last10 } }, select: { id: true } });
    if (custStop) {
    await prisma.customer.update({ where: { id: custStop.id }, data: { marketingOptIn: false, marketingOptOutAt: new Date() } });
    return { reply: "Listo: no volverás a recibir promociones. Si quieres reactivarlas, avísanos en la tienda." };
    }
    return { reply: "No encontré tu número entre nuestros clientes, así que no tienes promociones activas con nosotros." };
    }

    // ¿Empleado con número vinculado, cliente registrado o número permitido?
 // ¿Usuario vinculado (por su teléfono registrado), proveedor o cliente?
 let user = await prisma.user.findUnique({ where: { whatsappPhone: from }, select: { id: true, name: true, role: true, active: true, whatsappPhone: true } });
 if (!user) {
 const last10 = from.slice(-10);
 const cand = await prisma.user.findFirst({ where: { whatsappPhone: { contains: last10 } }, select: { id: true, name: true, role: true, active: true, whatsappPhone: true } });
 if (cand?.whatsappPhone && cand.whatsappPhone.replace(/[^\d]/g, "").slice(-10) === last10) user = cand;
 }
 if (!user) {
 // 1) Proveedor identificado por el teléfono de su ficha.
 const supplier = await findSupplierByPhone(from);
 if (supplier) return await handleSupplierMessage(supplier, raw, cfg);

 // 2) Cliente registrado.
 const customer = await findCustomerByPhone(from);
 if (customer) return await handleCustomerMessage(customer, raw, cfg);

 // 3) Cualquier número no identificado se atiende como CLIENTE (nunca como usuario/admin).
 const createdCustomer = await prisma.customer.create({
 data: {
 name: (raw.pushName || "Cliente WhatsApp").trim().slice(0, 120),
 phone: from,
 active: true,
 marketingOptIn: false,
 },
 select: { id: true, name: true, whatsappVerifiedAt: true },
 }).catch(() => null);
 if (!createdCustomer) return { reply: null, reason: "no-cliente" };
 await prisma.auditLog.create({
 data: {
 userId: 0, userName: "WhatsApp", userRole: "SYSTEM",
 action: "create", entity: "customer", entityId: createdCustomer.id,
 description: `Cliente creado desde WhatsApp: ${createdCustomer.name}`,
 details: JSON.stringify({ phoneMasked: `••••${from.slice(-4)}` }),
 },
 }).catch(() => undefined);
 return await handleCustomerMessage(createdCustomer, raw, cfg);
 }

 const ctx: ToolContext = { userId: user.id, userName: user.name || "usuario", role: normalizeRole(user.role) };

    const cmd = parseCommand(raw.text);
    if (cmd) {
      const reply = await runCommand(cmd, ctx);
      return { reply };
    }

    if (!cfg.autoReply) return { reply: null, reason: "autoReply-desactivado" };

    const ai = await getAiConfig();
    if (!ai.enabled || !ai.baseUrl || !ai.apiKey || !ai.model) {
      return { reply: "El agente de IA no está configurado todavía." };
    }

    // Conversación por número (se guarda el hash del número, no el número).
    const hash = phoneHash(from);
    let conv = await prisma.agentConversation.findFirst({ where: { channel: "whatsapp", phoneHash: hash }, orderBy: { updatedAt: "desc" } });
    if (!conv) {
      conv = await prisma.agentConversation.create({ data: { userId: ctx.userId, channel: "whatsapp", phoneHash: hash, title: raw.text.slice(0, 80) } });
    }
    const prev = await prisma.agentMessage.findMany({
      where: { conversationId: conv.id, role: { in: ["user", "assistant"] } },
      orderBy: { createdAt: "desc" },
      take: 6,
      select: { role: true, content: true },
    });
    const history = prev.reverse() as Array<{ role: "user" | "assistant"; content: string }>;

    const result = await runAgent({ cfg: ai, ctx, businessName: process.env.BUSINESS_NAME || "mi negocio", history, message: raw.text });

    await prisma.agentMessage.create({ data: { conversationId: conv.id, role: "user", content: raw.text } });
    for (const t of result.trace) {
      await prisma.agentMessage.create({ data: { conversationId: conv.id, role: "tool", toolName: t.name, toolArgs: t.args, toolResultSummary: t.resultSummary } });
    }
    await prisma.agentMessage.create({ data: { conversationId: conv.id, role: "assistant", content: result.reply, tokens: result.tokens } });
    await prisma.agentConversation.update({ where: { id: conv.id }, data: { updatedAt: new Date() } });

    return { reply: result.reply.slice(0, 3500) };
  } catch (e) {
    console.error("[whatsapp] error procesando entrante:", e instanceof Error ? e.message : e);
    return { reply: null, reason: "error" };
  }
}

// ---- Bucle de entrada ------------------------------------------------------

async function readCursor(): Promise<number> {
  const s = state();
  if (s.cursor >= 0) return s.cursor;
  const row = await prisma.appSetting.findUnique({ where: { key: CURSOR_KEY } });
  s.cursor = Number(row?.value || 0) || 0;
  return s.cursor;
}

async function writeCursor(v: number): Promise<void> {
  state().cursor = v;
  await prisma.appSetting.upsert({ where: { key: CURSOR_KEY }, update: { value: String(v) }, create: { key: CURSOR_KEY, value: String(v) } });
}

/** Revisa los entrantes una vez (lo llama el bucle y también /api/whatsapp). */
export async function pollIncomingOnce(): Promise<{ processed: number }> {
  const cfg = await getWhatsAppConfig();
  if (!cfg.enabled) return { processed: 0 };
  const since = await readCursor();
  const { messages, cursor } = await bridgeIncoming(since);
  let processed = 0;
  for (const m of messages) {
    const res = await handleIncoming({ from: m.from, text: m.text, pushName: m.pushName });
    if (res.reply) {
      await bridgeSend(m.from, res.reply);
    }
    processed++;
  }
  if (cursor > since) await writeCursor(cursor);
  return { processed };
}

export function startWhatsAppInboundLoop(): void {
  const s = state();
  if (s.started) return;
  s.started = true;
  const tick = async () => {
    if (s.running) return;
    s.running = true;
    try {
      await pollIncomingOnce();
    } catch {
      /* silencioso: se reintenta en el siguiente ciclo */
    } finally {
      s.running = false;
    }
  };
  setTimeout(() => void tick(), 8000);
  setInterval(() => void tick(), 6000);
  console.log("[whatsapp] loop de entrantes iniciado (cada 6 s)");
}
