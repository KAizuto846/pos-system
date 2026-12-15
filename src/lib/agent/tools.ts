// Catálogo de herramientas del agente (§5.2.2). SOLO LECTURA: ninguna tool
// escribe en la base ni llama a POST internos. Cada una valida sus argumentos
// y respeta el rol (permissions.ts).

import { prisma } from "@/lib/db";
import { salesScopeUserId, roleAtLeast, type AgentRole, type ToolContext } from "./permissions";

export interface ToolDef {
  name: string;
  description: string;
  /** JSON Schema para el parámetro `parameters` de la API de chat completions. */
  parameters: Record<string, unknown>;
  minRole: AgentRole;
  run: (args: Record<string, unknown>, ctx: ToolContext) => Promise<unknown>;
}

const DAY = 86_400_000;

function str(v: unknown, max = 120): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function isoArg(v: unknown): Date | null {
  if (typeof v !== "string" || !v.trim()) return null;
  // "YYYY-MM-DD" se interpreta como día LOCAL (no UTC): si no, en México el
  // 1 de diciembre a medianoche UTC cae el 30 de noviembre y el rango se corre.
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

/** Acepta fechas ISO o atajos: hoy | ayer | semana | mes | 7d | 30d. */
export function resolveRange(desde: unknown, hasta: unknown, now = new Date()): { from: Date; to: Date } {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const keyword = (k: string): { from: Date; to: Date } | null => {
    const t = k.toLowerCase().trim();
    if (t === "hoy") return { from: startOfDay(now), to: now };
    if (t === "ayer") {
      const y = new Date(now.getTime() - DAY);
      return { from: startOfDay(y), to: new Date(y.getFullYear(), y.getMonth(), y.getDate(), 23, 59, 59) };
    }
    if (t === "semana") return { from: startOfDay(new Date(now.getTime() - 6 * DAY)), to: now };
    if (t === "mes") return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: now };
    const m = /^(\d{1,3})d$/.exec(t);
    if (m) return { from: startOfDay(new Date(now.getTime() - Number(m[1]) * DAY)), to: now };
    return null;
  };

  const dk = typeof desde === "string" ? keyword(desde) : null;
  const hk = typeof hasta === "string" ? keyword(hasta) : null;
  const from = dk?.from ?? isoArg(desde) ?? startOfDay(new Date(now.getTime() - 6 * DAY));
  const to = hk?.to ?? isoArg(hasta) ?? now;
  return { from, to };
}

function rangeParams(): Record<string, unknown> {
  return {
    type: "object",
    properties: {
      desde: { type: "string", description: "Inicio: fecha ISO o hoy|ayer|semana|mes|7d|30d" },
      hasta: { type: "string", description: "Fin: fecha ISO o hoy|semana|mes" },
    },
  };
}

const money = (n: number) => Math.round((n || 0) * 100) / 100;

export const TOOLS: ToolDef[] = [
  {
    name: "buscar_producto",
    description: "Busca productos por nombre o código de barras. Devuelve nombre, código, precio, stock y si está activo.",
    parameters: {
      type: "object",
      properties: { q: { type: "string", description: "Nombre o código de barras" } },
      required: ["q"],
    },
    minRole: "CUSTOMER",
    run: async (args, ctx) => {
      const q = str(args.q, 60);
      if (!q) return { error: "Escribe el nombre o código a buscar" };
      const products = await prisma.product.findMany({
        where: { OR: [{ name: { contains: q } }, { barcode: { contains: q } }] },
        select: { name: true, barcode: true, price: true, cost: true, stock: true, minStock: true, active: true },
        take: 10,
        orderBy: { name: "asc" },
      });
      return {
        resultados: products.map((p) => ({
          nombre: p.name,
          codigo: p.barcode,
          precio: money(p.price),
          ...(ctx.role === "ADMIN" ? { costo: money(p.cost) } : {}),
          stock: p.stock,
          minimo: p.minStock,
          activo: p.active,
        })),
      };
    },
  },
  {
    name: "stock_bajo",
    description: "Lista productos activos con stock igual o por debajo del mínimo.",
    parameters: { type: "object", properties: {} },
    minRole: "CUSTOMER",
    run: async (_args, ctx) => {
      const low = await prisma.product.findMany({
        where: { active: true, stock: { lte: prisma.product.fields.minStock } },
        select: { name: true, barcode: true, stock: true, minStock: true, price: true, cost: true },
        orderBy: { stock: "asc" },
        take: 40,
      });
      return {
        productos: low.map((p) => ({
          nombre: p.name,
          codigo: p.barcode,
          stock: p.stock,
          minimo: p.minStock,
          ...(ctx.role === "ADMIN" ? { costo: money(p.cost), precio: money(p.price) } : {}),
        })),
      };
    },
  },
  {
    name: "ventas_periodo",
    description: "Total vendido, número de tickets y ticket promedio en un rango de fechas.",
    parameters: rangeParams(),
    minRole: "HELPER",
    run: async (args, ctx) => {
      const { from, to } = resolveRange(args.desde, args.hasta);
      const scope = salesScopeUserId(ctx);
      const where = { createdAt: { gte: from, lte: to }, ...(scope ? { userId: scope } : {}) };
      const [agg, count, refunds] = await Promise.all([
        prisma.sale.aggregate({ where, _sum: { total: true } }),
        prisma.sale.count({ where }),
        prisma.refund.aggregate({ where: { createdAt: { gte: from, lte: to }, ...(scope ? { userId: scope } : {}) }, _sum: { amount: true } }),
      ]);
      const total = money(agg._sum.total ?? 0);
      const refunded = money(refunds._sum.amount ?? 0);
      return {
        desde: from.toISOString(),
        hasta: to.toISOString(),
        alcance: scope ? "solo tus ventas" : "todo el negocio",
        total: money(total - refunded),
        ventas_brutas: total,
        reembolsos: refunded,
        tickets: count,
        ticket_promedio: count > 0 ? money(total / count) : 0,
      };
    },
  },
  {
    name: "desglose_pagos",
    description: "Ventas por método de pago en un rango de fechas.",
    parameters: rangeParams(),
    minRole: "HELPER",
    run: async (args, ctx) => {
      const { from, to } = resolveRange(args.desde, args.hasta);
      const scope = salesScopeUserId(ctx);
      const sales = await prisma.sale.findMany({
        where: { createdAt: { gte: from, lte: to }, ...(scope ? { userId: scope } : {}) },
        select: { total: true, paymentMethod: { select: { name: true } } },
      });
      const by = new Map<string, { total: number; count: number }>();
      for (const s of sales) {
        const k = s.paymentMethod?.name || "Sin método";
        const cur = by.get(k) ?? { total: 0, count: 0 };
        cur.total += s.total;
        cur.count++;
        by.set(k, cur);
      }
      return { desde: from.toISOString(), hasta: to.toISOString(), pagos: [...by.entries()].map(([metodo, v]) => ({ metodo, total: money(v.total), tickets: v.count })) };
    },
  },
  {
    name: "top_productos",
    description: "Productos más vendidos por unidades en un rango (incluye margen). Solo administrador.",
    parameters: {
      type: "object",
      properties: {
        desde: { type: "string" },
        hasta: { type: "string" },
        limite: { type: "number", description: "Máximo de productos (1-20)" },
      },
    },
    minRole: "ADMIN",
    run: async (args) => {
      const { from, to } = resolveRange(args.desde, args.hasta);
      const limit = Math.min(20, Math.max(1, Number(args.limite) || 5));
      const grouped = await prisma.saleItem.groupBy({
        by: ["productId"],
        where: { sale: { createdAt: { gte: from, lte: to } } },
        _sum: { quantity: true },
        _count: { _all: true },
        orderBy: { _sum: { quantity: "desc" } },
        take: limit,
      });
      const products = await prisma.product.findMany({
        where: { id: { in: grouped.map((g) => g.productId) } },
        select: { id: true, name: true, price: true, cost: true },
      });
      return {
        desde: from.toISOString(),
        hasta: to.toISOString(),
        productos: grouped.map((g) => {
          const p = products.find((x) => x.id === g.productId);
          return {
            nombre: p?.name ?? `#${g.productId}`,
            unidades: g._sum.quantity ?? 0,
            tickets: g._count._all,
            margen_estimado: p ? money((p.price - p.cost) * (g._sum.quantity ?? 0)) : null,
          };
        }),
      };
    },
  },
  {
    name: "pedidos_pendientes",
    description: "Pedidos a proveedores pendientes de recibir, con número de líneas.",
    parameters: { type: "object", properties: {} },
    minRole: "CASHIER",
    run: async () => {
      const orders = await prisma.supplierOrder.findMany({
        where: { status: "pending" },
        select: { id: true, createdAt: true, supplier: { select: { name: true } }, _count: { select: { items: true } } },
        orderBy: { createdAt: "desc" },
        take: 15,
      });
      return {
        pedidos: orders.map((o) => ({ id: o.id, proveedor: o.supplier?.name ?? "—", lineas: o._count.items, creado: o.createdAt.toISOString() })),
      };
    },
  },
  {
    name: "lote_por_vencer",
    description: "Lotes con existencia que caducan dentro de N días (por defecto 60).",
    parameters: { type: "object", properties: { dias: { type: "number", description: "Días hacia adelante (1-365)" } } },
    minRole: "ADMIN",
    run: async (args) => {
      const dias = Math.min(365, Math.max(1, Number(args.dias) || 60));
      const until = new Date(Date.now() + dias * DAY);
      const batches = await prisma.productBatch.findMany({
        where: { quantity: { gt: 0 }, expiresAt: { not: null, lte: until } },
        select: { quantity: true, expiresAt: true, product: { select: { name: true, barcode: true } } },
        orderBy: { expiresAt: "asc" },
        take: 30,
      });
      return {
        dias,
        lotes: batches.map((b) => ({ producto: b.product?.name ?? "—", codigo: b.product?.barcode ?? "", cantidad: b.quantity, caduca: b.expiresAt?.toISOString().slice(0, 10) })),
      };
    },
  },
  {
    name: "estado_turno",
    description: "Resumen del turno abierto del usuario: ventas, tickets y neto desde el último corte.",
    parameters: { type: "object", properties: {} },
    minRole: "HELPER",
    run: async (_args, ctx) => {
      const { getCurrentShiftRange } = await import("@/lib/shift");
      const { start, end } = await getCurrentShiftRange(ctx.userId);
      const where = { userId: ctx.userId, createdAt: { gte: start, lte: end } };
      const [agg, count] = await Promise.all([
        prisma.sale.aggregate({ where, _sum: { total: true } }),
        prisma.sale.count({ where }),
      ]);
      return {
        inicio: start.toISOString(),
        fin: end.toISOString(),
        ventas: count,
        total: money(agg._sum.total ?? 0),
      };
    },
  },
  {
    name: "consultar_cliente",
    description: "Busca un cliente por nombre o teléfono y devuelve gasto acumulado y última compra. Solo administrador.",
    parameters: {
      type: "object",
      properties: { q: { type: "string", description: "Nombre o teléfono" } },
      required: ["q"],
    },
    minRole: "ADMIN",
    run: async (args) => {
      const q = str(args.q, 60);
      if (!q) return { error: "Escribe el nombre o teléfono" };
      const customers = await prisma.customer.findMany({
        where: { OR: [{ name: { contains: q } }, { phone: { contains: q } }] },
        select: { name: true, phone: true, totalSpent: true, purchaseCount: true, lastPurchaseAt: true },
        take: 8,
      });
      return {
        clientes: customers.map((c) => ({
          nombre: c.name,
          telefono: c.phone,
          gasto_total: money(c.totalSpent),
          compras: c.purchaseCount,
          ultima_compra: c.lastPurchaseAt ? c.lastPurchaseAt.toISOString().slice(0, 10) : null,
        })),
      };
    },
  },
];

export const TOOLS_BY_NAME: Record<string, ToolDef> = Object.fromEntries(TOOLS.map((t) => [t.name, t]));

export function toolsForRole(role: string): ToolDef[] {
  return TOOLS.filter((t) => roleAtLeast(role, t.minRole));
}

/** Definiciones en formato OpenAI para el parámetro `tools`. */
export function openAiTools(role: string): Array<{ type: "function"; function: { name: string; description: string; parameters: Record<string, unknown> } }> {
  return toolsForRole(role).map((t) => ({
    type: "function" as const,
    function: { name: t.name, description: t.description, parameters: t.parameters },
  }));
}
